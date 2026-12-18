import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const examId = asText(body.examId);
  const questionAr = asText(body.questionAr) ?? asText(body.question);
  const explicitQuestionEn = asText(body.questionEn);
  const points = body.points === undefined ? 1 : body.points;
  const rawOptions: unknown = body.options;
  const correctIndex: unknown = body.correctIndex;

  if (!examId || !questionAr || !Array.isArray(rawOptions) || rawOptions.length < 2) {
    return NextResponse.json({ error: "بيانات الاختبار غير صحيحة" }, { status: 400 });
  }
  if (!Number.isInteger(points) || (points as number) < 1) {
    return NextResponse.json({ error: "درجات السؤال يجب أن تكون رقمًا صحيحًا أكبر من صفر" }, { status: 400 });
  }

  type DraftOption = { optionTextAr: string; optionTextEn: string | null; isCorrect: boolean };
  let options: DraftOption[];
  if (rawOptions.every((option) => typeof option === "string")) {
    if (
      !Number.isInteger(correctIndex) ||
      (correctIndex as number) < 0 ||
      (correctIndex as number) >= rawOptions.length
    ) {
      return NextResponse.json({ error: "بيانات الاختبار غير صحيحة" }, { status: 400 });
    }
    options = (rawOptions as string[]).map((option, index) => ({
      optionTextAr: option.trim(),
      optionTextEn: null,
      isCorrect: index === correctIndex,
    }));
  } else {
    const resolved = (rawOptions as { optionTextAr?: unknown; optionTextEn?: unknown; isCorrect?: unknown }[]).map(
      (option) => ({
        optionTextAr: asText(option.optionTextAr),
        optionTextEn: asText(option.optionTextEn),
        isCorrect: option.isCorrect === true,
      })
    );
    if (resolved.some((option) => !option.optionTextAr)) {
      return NextResponse.json({ error: "نص الخيار بالعربية مطلوب" }, { status: 400 });
    }
    if (resolved.filter((option) => option.isCorrect).length !== 1) {
      return NextResponse.json({ error: "كل سؤال يجب أن يحتوي على إجابة صحيحة واحدة" }, { status: 400 });
    }
    options = resolved as DraftOption[];
  }

  if (!(await prisma.exam.findUnique({ where: { id: examId }, select: { id: true } }))) {
    return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });
  }

  const toTranslate: TranslationItem[] = [];
  if (needsEnglishTranslation(questionAr, explicitQuestionEn)) {
    toTranslate.push({ key: "q", text: questionAr, context: "exam_question" });
  }
  for (const [index, option] of options.entries()) {
    if (needsEnglishTranslation(option.optionTextAr, option.optionTextEn)) {
      toTranslate.push({ key: `o_${index}`, text: option.optionTextAr, context: "exam_option" });
    }
  }

  let translatedMap: Record<string, string> = {};
  let fallback = false;
  if (toTranslate.length > 0) {
    const result = await translateBatchStrictArToEn(toTranslate);
    translatedMap = result.translations;
    fallback = result.failedKeys.length > 0;
  }

  const finalQuestionEn = translatedMap.q ?? explicitQuestionEn ?? questionAr;

  try {
    const orderIndex = await prisma.examQuestion.count({ where: { examId } });
    const created = await prisma.$transaction(async (tx) => {
      const question = await tx.examQuestion.create({
        data: {
          examId,
          questionTextAr: questionAr,
          questionTextEn: finalQuestionEn,
          points: points as number,
          orderIndex,
        },
      });
      await tx.examQuestionOption.createMany({
        data: options.map((option, index) => ({
          questionId: question.id,
          optionTextAr: option.optionTextAr,
          optionTextEn: translatedMap[`o_${index}`] ?? option.optionTextEn ?? option.optionTextAr,
          isCorrect: option.isCorrect,
        })),
      });
      return tx.examQuestion.findUnique({ where: { id: question.id }, include: { options: true } });
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(created, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "يوجد سؤال بنفس الترتيب في هذا الاختبار" }, { status: 409 });
    }
    throw error;
  }
}