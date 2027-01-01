import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { deleteExamWithDependencies } from "@/lib/delete-course";
import { removeExamSourceStorageFiles } from "@/lib/exam-sources-server";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ examId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function GET(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { examId } = await params;
  if (!UUID_RE.test(examId)) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  const [exam, attemptsCount, completedAttemptsCount] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: examId },
      include: {
        course: { select: { id: true, titleAr: true } },
        lesson: { select: { id: true, titleAr: true, titleEn: true } },
        questions: {
          include: {
            options: {
              orderBy: { createdAt: "asc" },
              include: { _count: { select: { selectedInAnswers: true } } },
            },
            _count: { select: { answers: true } },
          },
          orderBy: { orderIndex: "asc" },
        },
        aiSource: { select: { sourceMode: true, transcriptText: true, focusInstructions: true, updatedAt: true } },
        sourceFiles: { orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.examAttempt.count({ where: { examId } }),
    prisma.examAttempt.count({ where: { examId, status: "completed" } }),
  ]);

  if (!exam) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });
  return NextResponse.json({
    ...exam,
    attemptsCount,
    completedAttemptsCount,
  });
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { examId } = await params;
  if (!UUID_RE.test(examId)) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });
  const body = await request.json();
  const passing = body.passingScorePercentage;
  const max = body.maxAttempts;
  if (passing !== undefined && (!Number.isInteger(passing) || passing < 0 || passing > 100)) {
    return NextResponse.json({ error: "درجة النجاح يجب أن تكون بين 0 و 100" }, { status: 400 });
  }
  if (max !== undefined && (!Number.isInteger(max) || max < 1)) {
    return NextResponse.json({ error: "عدد المحاولات يجب أن يكون 1 على الأقل" }, { status: 400 });
  }
  const existing = await prisma.exam.findUnique({
    where: { id: examId },
    select: { courseId: true, titleAr: true, titleEn: true },
  });
  if (!existing) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });
  let lessonId: string | null | undefined = undefined;
  if (body.lessonId !== undefined) {
    const requested = asText(body.lessonId);
    if (requested === null) {
      lessonId = null;
    } else {
      const lesson = await prisma.lesson.findUnique({ where: { id: requested }, select: { courseId: true } });
      if (!lesson || lesson.courseId !== existing.courseId) {
        return NextResponse.json({ error: "الفيديو المختار لا يتبع دورة هذا الاختبار" }, { status: 400 });
      }
      const taken = await prisma.exam.findFirst({
        where: { lessonId: requested, id: { not: examId } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: "هذا الدرس لديه اختبار بالفعل." }, { status: 409 });
      }
      lessonId = requested;
    }
  }

  const nextTitleAr = asText(body.titleAr);
  const explicitTitleEn = asText(body.titleEn);
  let titleEnUpdate: string | undefined;
  let fallback = false;
  if (nextTitleAr) {
    if (explicitTitleEn && !needsEnglishTranslation(nextTitleAr, explicitTitleEn)) {
      titleEnUpdate = explicitTitleEn;
    } else if (nextTitleAr !== existing.titleAr || needsEnglishTranslation(nextTitleAr, existing.titleEn)) {
      const translated = await translateBatchStrictArToEn([
        { key: "titleEn", text: nextTitleAr, context: "exam_title" },
      ]);
      if (translated.translatedKeys.includes("titleEn") || translated.skippedKeys.includes("titleEn")) {
        titleEnUpdate = translated.translations.titleEn;
      } else {
        fallback = true;
        if (nextTitleAr !== existing.titleAr) titleEnUpdate = translated.translations.titleEn;
      }
    }
  } else if (explicitTitleEn) {
    titleEnUpdate = explicitTitleEn;
  }

  try {
    const exam = await prisma.exam.update({
      where: { id: examId },
      data: {
        titleAr: nextTitleAr ?? undefined,
        titleEn: titleEnUpdate,
        passingScorePercentage: passing ?? undefined,
        maxAttempts: max ?? undefined,
        lessonId,
      },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(exam, { headers });
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
      return NextResponse.json({ error: "هذا الدرس لديه اختبار بالفعل." }, { status: 409 });
    }
    return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { examId } = await params;
  if (!UUID_RE.test(examId)) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: { id: true, titleAr: true },
  });
  if (!exam) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  try {
    const attachedFiles = await prisma.examSourceFile.findMany({
      where: { examId },
      select: { storagePath: true },
    });
    await prisma.$transaction(async (tx) => {
      await deleteExamWithDependencies(tx, examId);
    });
    if (attachedFiles.length > 0) {
      await removeExamSourceStorageFiles(attachedFiles.map((f) => f.storagePath));
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[admin/exams/delete] failed", examId, error);
    return NextResponse.json(
      { error: "تعذر حذف الاختبار بسبب خطأ في قاعدة البيانات — راجع سجلات الخادم" },
      { status: 500 }
    );
  }
}
