import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { UUID_RE } from "@/lib/ai-exam-generator";
import { MAX_SOURCE_FILES_PER_EXAM, incomingSourceFileSchema } from "@/lib/exam-sources";
import {
  ExamSourceError,
  attachExamSourceFilesTx,
  loadExamSourcesPayload,
} from "@/lib/exam-sources-server";

type Context = { params: Promise<{ examId: string }> };

const attachPayloadSchema = z.object({
  files: z.array(incomingSourceFileSchema).min(1, "أرسل ملفًا واحدًا على الأقل").max(MAX_SOURCE_FILES_PER_EXAM),
});

export async function POST(request: Request, { params }: Context) {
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

  const rawBody = await request.json().catch(() => null);
  const normalized =
    rawBody && typeof rawBody === "object" && !Array.isArray((rawBody as { files?: unknown }).files)
      ? { files: [rawBody] }
      : rawBody;

  const parsed = attachPayloadSchema.safeParse(normalized);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "بيانات الملف غير صالحة." },
      { status: 400 }
    );
  }

  try {
    const addedCount = await prisma.$transaction(async (tx) =>
      attachExamSourceFilesTx(tx, examId, parsed.data.files)
    );
    const payload = await loadExamSourcesPayload(prisma, examId);
    return NextResponse.json({ addedCount, ...payload }, { status: 201 });
  } catch (error) {
    if (error instanceof ExamSourceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[admin/exams/sources/files POST]", error);
    return NextResponse.json({ error: "تعذر حفظ بيانات الملف المرفوع." }, { status: 500 });
  }
}