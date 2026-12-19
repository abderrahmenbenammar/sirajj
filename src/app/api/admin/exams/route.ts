import { NextResponse } from "next/server";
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

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asPositiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

type OptionInput = {
  optionTextAr?: unknown;
  optionTextEn?: unknown;
  isCorrect?: unknown;
};

type QuestionInput = {
  questionTextAr: unknown;
  questionTextEn?: unknown;
  points: unknown;
  options: unknown;
};

function validateQuestions(questions: unknown): string | null {
  if (!Array.isArray(questions)) return "بيانات الأسئلة غير صحيحة";
  for (const raw of questions as QuestionInput[]) {
    if (!asText(raw.questionTextAr)) {
      return "نص السؤال بالعربية مطلوب";
    }
    if (asPositiveInt(raw.points) === null) {
      return "درجات السؤال يجب أن تكون رقمًا صحيحًا أكبر من صفر";
    }
    if (!Array.isArray(raw.options) || raw.options.length < 2) {
      return "كل سؤال يجب أن يحتوي على خيارين على الأقل";
    }
    let correct = 0;
    for (const option of raw.options as OptionInput[]) {
      if (!asText(option.optionTextAr)) {
        return "نص الخيار بالعربية مطلوب";
      }
      if (option.isCorrect === true) correct += 1;
    }
    if (correct !== 1) return "كل سؤال يجب أن يحتوي على إجابة صحيحة واحدة";
  }
  return null;
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const exams = await prisma.exam.findMany({
    include: {
      course: { select: { id: true, titleAr: true } },
      lesson: { select: { id: true, titleAr: true, titleEn: true } },
      aiSource: { select: { updatedAt: true } },
      _count: { select: { questions: true, attempts: true, sourceFiles: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const invalidCounts = await Promise.all(
    exams.map((exam) =>
      prisma.examQuestion.count({ where: { examId: exam.id, options: { none: { isCorrect: true } } } })
    )
  );
  const pointsSums = await prisma.examQuestion.groupBy({
    by: ["examId"],
    where: { examId: { in: exams.map((exam) => exam.id) } },
    _sum: { points: true },
  });
  const pointsByExam = new Map(pointsSums.map((row) => [row.examId, row._sum.points ?? 0]));
  const transcriptRows =
    exams.length > 0
      ? await prisma.$queryRaw<Array<{ exam_id: string }>>`
          SELECT "exam_id" FROM "exam_sources"
          WHERE "transcript_text" IS NOT NULL AND btrim("transcript_text") <> ''
        `
      : [];
  const transcriptExamIds = new Set(transcriptRows.map((row) => row.exam_id));
  return NextResponse.json(
    exams.map((exam, index) => ({
      id: exam.id,
      courseId: exam.courseId,
      courseTitleAr: exam.course.titleAr,
      lessonId: exam.lessonId,
      lesson: exam.lesson,
      titleAr: exam.titleAr,
      titleEn: exam.titleEn,
      passingScorePercentage: exam.passingScorePercentage,
      maxAttempts: exam.maxAttempts,
      createdAt: exam.createdAt,
      updatedAt: exam.updatedAt,
      questionCount: exam._count.questions,
      totalPoints: pointsByExam.get(exam.id) ?? 0,
      attemptCount: exam._count.attempts,
      invalidQuestions: invalidCounts[index],
      available: exam._count.questions > 0 && invalidCounts[index] === 0,
      sourceFilesCount: exam._count.sourceFiles,
      hasSavedTranscript: transcriptExamIds.has(exam.id),
      hasSavedSource: transcriptExamIds.has(exam.id) || exam._count.sourceFiles > 0,
      savedSourceUpdatedAt: exam.aiSource?.updatedAt ?? null,
    }))
  );
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const courseId = asText(body.courseId);
  if (!courseId) {
    return NextResponse.json({ error: "بيانات الاختبار غير صحيحة" }, { status: 400 });
  }
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, titleAr: true, titleEn: true } });
  if (!course) {
    return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const explicitTitleAr = asText(body.titleAr);
  const titleAr = explicitTitleAr ?? `اختبار ${course.titleAr} — ${stamp}`;
  const lessonId = asText(body.lessonId);
  if (lessonId) {
    const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { courseId: true } });
    if (!lesson || lesson.courseId !== courseId) {
      return NextResponse.json({ error: "الفيديو المختار لا يتبع هذه الدورة" }, { status: 400 });
    }
    const taken = await prisma.exam.findFirst({ where: { lessonId }, select: { id: true } });
    if (taken) {
      return NextResponse.json({ error: "هذا الدرس لديه اختبار بالفعل." }, { status: 409 });
    }
  }
  const passing = body.passingScorePercentage ?? 60;
  const max = body.maxAttempts ?? 3;
  if (!Number.isInteger(passing) || passing < 0 || passing > 100) {
    return NextResponse.json({ error: "درجة النجاح يجب أن تكون بين 0 و 100" }, { status: 400 });
  }
  if (!Number.isInteger(max) || max < 1) {
    return NextResponse.json({ error: "عدد المحاولات يجب أن يكون 1 على الأقل" }, { status: 400 });
  }
  const hasQuestions = body.questions !== undefined && body.questions !== null;
  if (hasQuestions) {
    const questionsError = validateQuestions(body.questions);
    if (questionsError) return NextResponse.json({ error: questionsError }, { status: 400 });
  }
  const questions = (hasQuestions ? body.questions : []) as QuestionInput[];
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

  // Build one batched translation call for title + all questions + all options.
  const toTranslate: TranslationItem[] = [];
  let titleEn = asText(body.titleEn);
  if (!titleEn && !explicitTitleAr && course.titleEn && !needsEnglishTranslation(course.titleAr, course.titleEn)) {
    titleEn = `${course.titleEn} Exam — ${stamp}`;
  } else if (needsEnglishTranslation(titleAr, titleEn)) {
    toTranslate.push({ key: "exam_title", text: titleAr, context: "exam_title" });
  }

  for (const [qIndex, raw] of questions.entries()) {
    const qAr = asText(raw.questionTextAr) as string;
    const qEn = asText(raw.questionTextEn);
    if (needsEnglishTranslation(qAr, qEn)) {
      toTranslate.push({ key: `q_${qIndex}`, text: qAr, context: "exam_question" });
    }
    const opts = raw.options as OptionInput[];
    for (const [oIndex, option] of opts.entries()) {
      const oAr = asText(option.optionTextAr) as string;
      const oEn = asText(option.optionTextEn);
      if (needsEnglishTranslation(oAr, oEn)) {
        toTranslate.push({ key: `q_${qIndex}_o_${oIndex}`, text: oAr, context: "exam_option" });
      }
    }
  }

  let translatedMap: Record<string, string> = {};
  let fallback = false;
  if (toTranslate.length > 0) {
    const result = await translateBatchStrictArToEn(toTranslate);
    translatedMap = result.translations;
    fallback = result.failedKeys.length > 0;
  }

  const finalTitleEn = translatedMap.exam_title ?? titleEn ?? titleAr;

  let exam;
  try {
    exam = await prisma.$transaction(async (tx) => {
      const created = await tx.exam.create({
        data: {
          courseId,
          lessonId,
          titleAr,
          titleEn: finalTitleEn,
          passingScorePercentage: passing,
          maxAttempts: max,
        },
      });
      for (const [index, raw] of questions.entries()) {
        const qAr = asText(raw.questionTextAr) as string;
        const qEn = translatedMap[`q_${index}`] ?? asText(raw.questionTextEn) ?? qAr;
        const question = await tx.examQuestion.create({
          data: {
            examId: created.id,
            questionTextAr: qAr,
            questionTextEn: qEn,
            points: asPositiveInt(raw.points) as number,
            orderIndex: index,
          },
        });
        await tx.examQuestionOption.createMany({
          data: (raw.options as OptionInput[]).map((option, oIndex) => {
            const oAr = asText(option.optionTextAr) as string;
            const oEn = translatedMap[`q_${index}_o_${oIndex}`] ?? asText(option.optionTextEn) ?? oAr;
            return {
              questionId: question.id,
              optionTextAr: oAr,
              optionTextEn: oEn,
              isCorrect: option.isCorrect === true,
            };
          }),
        });
      }
      if (parsedAiSource) {
        await saveExamSourceBundleTx(tx, created.id, parsedAiSource);
      }
      return created;
    });
  } catch (error) {
    if (error instanceof ExamSourceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
      return NextResponse.json({ error: "هذا الدرس لديه اختبار بالفعل." }, { status: 409 });
    }
    throw error;
  }
  const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
  return NextResponse.json(exam, { status: 201, headers });
}