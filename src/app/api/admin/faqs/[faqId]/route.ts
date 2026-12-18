import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ faqId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { faqId } = await params;
  if (!UUID_RE.test(faqId)) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  const body = await request.json();
  const orderIndex = body.orderIndex;
  if (orderIndex !== undefined && (!Number.isInteger(orderIndex) || orderIndex < 0)) {
    return NextResponse.json({ error: "الترتيب غير صالح" }, { status: 400 });
  }

  const existing = await prisma.faq.findUnique({
    where: { id: faqId },
    select: { id: true, questionAr: true, questionEn: true, answerAr: true, answerEn: true },
  });
  if (!existing) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });

  const nextQAr = asText(body.questionAr);
  const explicitQEn = asText(body.questionEn);
  const nextAAr = asText(body.answerAr);
  const explicitAEn = asText(body.answerEn);

  const pending: TranslationItem[] = [];
  const changedArKeys = new Set<string>();
  let qEnUpdate: string | undefined;
  let aEnUpdate: string | undefined;

  if (nextQAr) {
    if (explicitQEn && !needsEnglishTranslation(nextQAr, explicitQEn)) {
      qEnUpdate = explicitQEn;
    } else if (nextQAr !== existing.questionAr || needsEnglishTranslation(nextQAr, existing.questionEn)) {
      pending.push({ key: "questionEn", text: nextQAr, context: "faq_question" });
      if (nextQAr !== existing.questionAr) changedArKeys.add("questionEn");
    }
  } else if (explicitQEn) {
    qEnUpdate = explicitQEn;
  }

  if (nextAAr) {
    if (explicitAEn && !needsEnglishTranslation(nextAAr, explicitAEn)) {
      aEnUpdate = explicitAEn;
    } else if (nextAAr !== existing.answerAr || needsEnglishTranslation(nextAAr, existing.answerEn)) {
      pending.push({ key: "answerEn", text: nextAAr, context: "faq_answer" });
      if (nextAAr !== existing.answerAr) changedArKeys.add("answerEn");
    }
  } else if (explicitAEn) {
    aEnUpdate = explicitAEn;
  }

  let fallback = false;
  if (pending.length > 0) {
    const result = await translateBatchStrictArToEn(pending);
    fallback = result.failedKeys.length > 0;
    for (const item of pending) {
      const ok = result.translatedKeys.includes(item.key) || result.skippedKeys.includes(item.key);
      if (ok || changedArKeys.has(item.key)) {
        if (item.key === "questionEn") qEnUpdate = result.translations.questionEn;
        if (item.key === "answerEn") aEnUpdate = result.translations.answerEn;
      }
    }
  }

  try {
    const faq = await prisma.faq.update({
      where: { id: faqId },
      data: {
        questionAr: nextQAr ?? undefined,
        questionEn: qEnUpdate,
        answerAr: nextAAr ?? undefined,
        answerEn: aEnUpdate,
        category: asText(body.category) ?? undefined,
        orderIndex: orderIndex ?? undefined,
      },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(faq, { headers });
  } catch {
    return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { faqId } = await params;
  if (!UUID_RE.test(faqId)) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  try {
    await prisma.faq.delete({ where: { id: faqId } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  }
}