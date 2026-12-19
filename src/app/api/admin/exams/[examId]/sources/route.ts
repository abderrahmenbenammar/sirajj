import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { UUID_RE } from "@/lib/ai-exam-generator";
import { saveExamSourceMetaSchema } from "@/lib/exam-sources";
import {
  ExamSourceError,
  loadExamSourcesPayload,
  saveExamSourceBundleTx,
} from "@/lib/exam-sources-server";

type Context = { params: Promise<{ examId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { examId } = await params;
  if (!UUID_RE.test(examId)) {
    return NextResponse.json({ error: "معرّف الاختبار غير صالح." }, { status: 400 });
  }

  const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { id: true } });
  if (!exam) {
    return NextResponse.json({ error: "الاختبار غير موجود." }, { status: 404 });
  }

  const payload = await loadExamSourcesPayload(prisma, examId);
  return NextResponse.json(payload);
}

export async function PUT(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { examId } = await params;
  if (!UUID_RE.test(examId)) {
    return NextResponse.json({ error: "معرّف الاختبار غير صالح." }, { status: 400 });
  }

  const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { id: true } });
  if (!exam) {
    return NextResponse.json({ error: "الاختبار غير موجود." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = saveExamSourceMetaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "بيانات المصدر غير صالحة." },
      { status: 400 }
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      await saveExamSourceBundleTx(tx, examId, parsed.data);
    });
    const payload = await loadExamSourcesPayload(prisma, examId);
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof ExamSourceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[admin/exams/sources PUT]", error);
    return NextResponse.json({ error: "تعذر حفظ النص المفرغ حاليًا." }, { status: 500 });
  }
}