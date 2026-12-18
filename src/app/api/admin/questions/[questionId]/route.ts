import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ questionId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { questionId } = await params;
  if (!UUID_RE.test(questionId)) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  const body = await request.json();
  const orderIndex = body.orderIndex;
  if (orderIndex !== undefined && (!Number.isInteger(orderIndex) || orderIndex < 0)) {
    return NextResponse.json({ error: "الترتيب غير صالح" }, { status: 400 });
  }
  const points = body.points;
  if (points !== undefined && (!Number.isInteger(points) || points < 1)) {
    return NextResponse.json({ error: "درجات السؤال يجب أن تكون رقمًا صحيحًا أكبر من صفر" }, { status: 400 });
  }

  const existing = await prisma.examQuestion.findUnique({
    where: { id: questionId },
    select: { id: true, questionTextAr: true, questionTextEn: true },
  });
  if (!existing) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });

  const nextAr = asText(body.questionTextAr) ?? asText(body.question);
  const explicitEn = asText(body.questionTextEn);
  let enUpdate: string | undefined;
  let fallback = false;

  if (nextAr) {
    if (explicitEn && !needsEnglishTranslation(nextAr, explicitEn)) {
      enUpdate = explicitEn;
    } else if (nextAr !== existing.questionTextAr || needsEnglishTranslation(nextAr, existing.questionTextEn)) {
      const translated = await translateBatchStrictArToEn([
        { key: "questionTextEn", text: nextAr, context: "exam_question" },
      ]);
      if (translated.translatedKeys.includes("questionTextEn") || translated.skippedKeys.includes("questionTextEn")) {
        enUpdate = translated.translations.questionTextEn;
      } else {
        fallback = true;
        if (nextAr !== existing.questionTextAr) enUpdate = translated.translations.questionTextEn;
      }
    }
  } else if (explicitEn) {
    enUpdate = explicitEn;
  }

  try {
    const question = await prisma.examQuestion.update({
      where: { id: questionId },
      data: {
        questionTextAr: nextAr ?? undefined,
        questionTextEn: enUpdate,
        points: points ?? undefined,
        orderIndex: orderIndex ?? undefined,
      },
      include: { options: true },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(question, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "يوجد سؤال بنفس الترتيب في هذا الاختبار" }, { status: 409 });
    }
    return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { questionId } = await params;
  if (!UUID_RE.test(questionId)) return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
  try {
    await prisma.examQuestion.delete({ where: { id: questionId } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "تعذر حذف السؤال — توجد إجابات مسجلة مرتبطة به" },
      { status: 409 }
    );
  }
}