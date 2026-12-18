import { NextResponse } from "next/server";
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

function asInt(value: unknown, fallback: number): number | null {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const questionAr = asText(body.questionAr) ?? asText(body.question);
  const answerAr = asText(body.answerAr) ?? asText(body.answer);
  if (!questionAr || !answerAr) {
    return NextResponse.json({ error: "السؤال والإجابة بالعربية حقول مطلوبة" }, { status: 400 });
  }
  const orderIndex = asInt(body.orderIndex, 0);
  if (orderIndex === null || orderIndex < 0) {
    return NextResponse.json({ error: "الترتيب غير صالح" }, { status: 400 });
  }

  let questionEn = asText(body.questionEn);
  let answerEn = asText(body.answerEn);
  const items: TranslationItem[] = [];
  if (needsEnglishTranslation(questionAr, questionEn)) {
    items.push({ key: "questionEn", text: questionAr, context: "faq_question" });
  }
  if (needsEnglishTranslation(answerAr, answerEn)) {
    items.push({ key: "answerEn", text: answerAr, context: "faq_answer" });
  }

  let fallback = false;
  if (items.length > 0) {
    const result = await translateBatchStrictArToEn(items);
    if ("questionEn" in result.translations) questionEn = result.translations.questionEn;
    if ("answerEn" in result.translations) answerEn = result.translations.answerEn;
    fallback = result.failedKeys.length > 0;
  }

  const faq = await prisma.faq.create({
    data: {
      questionAr,
      questionEn: questionEn ?? questionAr,
      answerAr,
      answerEn: answerEn ?? answerAr,
      category: asText(body.category) ?? "general",
      orderIndex,
    },
  });
  const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
  return NextResponse.json(faq, { status: 201, headers });
}