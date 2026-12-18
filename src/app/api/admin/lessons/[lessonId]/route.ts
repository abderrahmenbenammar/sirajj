import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { deleteLessonWithDependencies } from "@/lib/delete-course";
import { asVideoSeconds, resolveLessonVideoDuration } from "@/lib/certificates/videos";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ lessonId: string }> };

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { lessonId } = await params;
  if (!UUID_RE.test(lessonId)) return NextResponse.json({ error: "الدرس غير موجود" }, { status: 404 });
  const body = await request.json();
  const orderIndex = body.orderIndex ?? body.position;

  const existing = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, titleAr: true, titleEn: true },
  });
  if (!existing) return NextResponse.json({ error: "الدرس غير موجود" }, { status: 404 });

  const nextVideoUrl = asText(body.videoUrl);
  let videoDurationSeconds: number | null | undefined;
  if ("videoDurationSeconds" in body) {
    const explicit = asVideoSeconds(body.videoDurationSeconds);
    if (explicit === "INVALID") {
      return NextResponse.json({ error: "مدة الفيديو غير صالحة" }, { status: 400 });
    }
    videoDurationSeconds = explicit;
  } else if (nextVideoUrl) {
    const resolved = await resolveLessonVideoDuration(nextVideoUrl, null);
    if (resolved === "INVALID") {
      return NextResponse.json({ error: "مدة الفيديو غير صالحة" }, { status: 400 });
    }
    videoDurationSeconds = resolved;
  }

  const nextTitleAr = asText(body.titleAr) ?? asText(body.title);
  const explicitTitleEn = asText(body.titleEn);
  let titleEnUpdate: string | undefined;
  let fallback = false;

  if (nextTitleAr) {
    if (explicitTitleEn && !needsEnglishTranslation(nextTitleAr, explicitTitleEn)) {
      titleEnUpdate = explicitTitleEn;
    } else if (nextTitleAr !== existing.titleAr || needsEnglishTranslation(nextTitleAr, existing.titleEn)) {
      const translated = await translateBatchStrictArToEn([
        { key: "titleEn", text: nextTitleAr, context: "lesson_title" },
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
    const lesson = await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        titleAr: nextTitleAr ?? undefined,
        titleEn: titleEnUpdate,
        orderIndex: Number.isInteger(orderIndex) && orderIndex >= 0 ? orderIndex : undefined,
        videoUrl: nextVideoUrl ?? undefined,
        subtitleUrl: asText(body.subtitleUrl) ?? undefined,
        videoDurationSeconds,
      },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(lesson, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "يوجد درس بنفس الترتيب في هذه الدورة" }, { status: 409 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { lessonId } = await params;
  if (!UUID_RE.test(lessonId)) return NextResponse.json({ error: "الدرس غير موجود" }, { status: 404 });
  const exists = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: "الدرس غير موجود" }, { status: 404 });
  try {
    const result = await prisma.$transaction((tx) => deleteLessonWithDependencies(tx, lessonId));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("[admin/lessons/delete] failed", lessonId, error);
    return NextResponse.json({ error: "تعذر حذف الدرس — حاول مرة أخرى" }, { status: 500 });
  }
}