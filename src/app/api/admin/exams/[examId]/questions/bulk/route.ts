import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { saveExamSourceBundleSchema } from "@/lib/exam-sources";
import { ExamSourceError, saveExamSourceBundleTx } from "@/lib/exam-sources-server";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ examId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BATCH = 50;
const MAX_RETRIES = 5;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asPositiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

type IncomingOption = {
  optionTextAr?: unknown;
  optionTextEn?: unknown;
  isCorrect?: unknown;
};

type IncomingQuestion = {
  questionTextAr?: unknown;
  questionTextEn?: unknown;
  points?: unknown;
  options?: unknown;
};

type ValidQuestion = {
  questionTextAr: string;
  questionTextEn: string | null;
  points: number;
  options: Array<{ optionTextAr: string; optionTextEn: string | null; isCorrect: boolean }>;
};

export async function POST(request: Request, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { examId } = await context.params;
  if (!UUID_RE.test(examId)) {
    return NextResponse.json({ error: "معرّف الاختبار غير صالح." }, { status: 400 });
  }

  const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { id: true } });
  if (!exam) {
    return NextResponse.json({ error: "الاختبار غير موجود." }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as { questions?: unknown; aiSource?: unknown };
  let parsedAiSource: ReturnType<typeof saveExamSourceBundleSchema.parse> | null = null;
  if (body.aiSource !== undefined && body.aiSource !== null) {
    const check = saveExamSourceBundleSchema.safeParse(body.aiSource);
    if (!check.success) {
      return NextResponse.json(
        { error: check.error.issues[0]?.message ?? "بيانات النص المفرغ أو الملفات غير صالحة." },
        { status: 400 }
      );
    }
    parsedAiSource = check.data;
  }
  if (!Array.isArray(body.questions) || body.questions.length === 0) {
    return NextResponse.json({ error: "لم تُرسَل أي أسئلة لإضافتها." }, { status: 400 });
  }
  if (body.questions.length > MAX_BATCH) {
    return NextResponse.json(
      { error: `الحد الأقصى للدفعة الواحدة هو ${MAX_BATCH} سؤالًا.` },
      { status: 400 }
    );
  }

  const sanitized: ValidQuestion[] = [];
  for (const raw of body.questions as IncomingQuestion[]) {
    const questionTextAr = asText(raw?.questionTextAr);
    const points = asPositiveInt(raw?.points);
    if (!questionTextAr) {
      return NextResponse.json({ error: "نص كل سؤال بالعربية مطلوب." }, { status: 400 });
    }
    if (points === null) {
      return NextResponse.json({ error: "درجة كل سؤال يجب أن تكون رقمًا صحيحًا أكبر من صفر." }, { status: 400 });
    }
    if (!Array.isArray(raw?.options) || raw.options.length < 2) {
      return NextResponse.json({ error: "كل سؤال يجب أن يحتوي على خيارين على الأقل." }, { status: 400 });
    }
    const opts: ValidQuestion["options"] = [];
    let correctCount = 0;
    for (const opt of raw.options as IncomingOption[]) {
      const optionTextAr = asText(opt?.optionTextAr);
      if (!optionTextAr) {
        return NextResponse.json({ error: "نص كل خيار بالعربية مطلوب." }, { status: 400 });
      }
      const isCorrect = opt?.isCorrect === true;
      if (isCorrect) correctCount += 1;
      opts.push({
        optionTextAr,
        optionTextEn: asText(opt?.optionTextEn),
        isCorrect,
      });
    }
    if (correctCount !== 1) {
      return NextResponse.json({ error: "كل سؤال يجب أن يحتوي على إجابة صحيحة واحدة فقط." }, { status: 400 });
    }
    sanitized.push({
      questionTextAr,
      questionTextEn: asText(raw?.questionTextEn),
      points,
      options: opts,
    });
  }

  const toTranslate: TranslationItem[] = [];
  sanitized.forEach((q, qIndex) => {
    if (needsEnglishTranslation(q.questionTextAr, q.questionTextEn)) {
      toTranslate.push({ key: `q_${qIndex}`, text: q.questionTextAr, context: "exam_question" });
    }
    q.options.forEach((opt, oIndex) => {
      if (needsEnglishTranslation(opt.optionTextAr, opt.optionTextEn)) {
        toTranslate.push({ key: `q_${qIndex}_o_${oIndex}`, text: opt.optionTextAr, context: "exam_option" });
      }
    });
  });

  let translatedMap: Record<string, string> = {};
  let translationFallbackCount = 0;
  if (toTranslate.length > 0) {
    try {
      const result = await translateBatchStrictArToEn(toTranslate);
      translatedMap = result.translations;
      translationFallbackCount = result.failedKeys.length;
    } catch (error) {
      console.error("[admin/exams/bulk] translation failed", error);
      translationFallbackCount = toTranslate.length;
    }
  }

  let totalQuestions = 0;
  let inserted = false;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      totalQuestions = await prisma.$transaction(
        async (tx) => {
          const last = await tx.examQuestion.findFirst({
            where: { examId },
            orderBy: { orderIndex: "desc" },
            select: { orderIndex: true },
          });
          const startOrder = (last?.orderIndex ?? -1) + 1;

          for (const [qIndex, q] of sanitized.entries()) {
            const created = await tx.examQuestion.create({
              data: {
                examId,
                questionTextAr: q.questionTextAr,
                questionTextEn: translatedMap[`q_${qIndex}`] ?? q.questionTextEn ?? q.questionTextAr,
                points: q.points,
                orderIndex: startOrder + qIndex,
              },
            });
            await tx.examQuestionOption.createMany({
              data: q.options.map((opt, oIndex) => ({
                questionId: created.id,
                optionTextAr: opt.optionTextAr,
                optionTextEn: translatedMap[`q_${qIndex}_o_${oIndex}`] ?? opt.optionTextEn ?? opt.optionTextAr,
                isCorrect: opt.isCorrect,
              })),
            });
          }

          if (parsedAiSource) {
            await saveExamSourceBundleTx(tx, examId, parsedAiSource);
          }
          return tx.examQuestion.count({ where: { examId } });
        },
        { maxWait: 15000, timeout: 25000 }
      );
      inserted = true;
      break;
    } catch (error) {
      if (error instanceof ExamSourceError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        continue;
      }
      throw error;
    }
  }

  if (!inserted) {
    return NextResponse.json(
      { error: "تعذر تحديد ترتيب الأسئلة بسبب تعديل متزامن، حاول مجددًا." },
      { status: 409 }
    );
  }

  const headers =
    translationFallbackCount > 0 ? { "X-Siraj-Translation-Fallback": "true" } : undefined;

  return NextResponse.json(
    {
      createdCount: sanitized.length,
      examId,
      totalQuestions,
      translationFallbackCount,
    },
    { status: 201, headers }
  );
}