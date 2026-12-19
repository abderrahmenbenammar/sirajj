import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { UUID_RE } from "@/lib/ai-exam-generator";
import { removeExamSourceStorageFiles } from "@/lib/exam-sources-server";

type Context = { params: Promise<{ examId: string; fileId: string }> };

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { examId, fileId } = await params;
  if (!UUID_RE.test(examId) || !UUID_RE.test(fileId)) {
    return NextResponse.json({ error: "المعرّف غير صالح." }, { status: 400 });
  }

  const existing = await prisma.examSourceFile.findFirst({
    where: { id: fileId, examId },
    select: { id: true, storagePath: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "الملف غير موجود." }, { status: 404 });
  }

  await prisma.examSourceFile.delete({ where: { id: existing.id } });
  await removeExamSourceStorageFiles([existing.storagePath]);

  return NextResponse.json({ success: true });
}