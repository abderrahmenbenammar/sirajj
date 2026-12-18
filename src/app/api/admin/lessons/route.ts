import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createLessonWithNextOrder, LessonOrderConflictError } from "@/lib/lesson-order";
import { resolveLessonVideoDuration } from "@/lib/certificates/videos";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const courseId = asText(body.courseId);
  const titleAr = asText(body.titleAr) ?? asText(body.title);
  const videoUrl = asText(body.videoUrl);
  if (!courseId || !titleAr || !videoUrl) {
    return NextResponse.json({ error: "بيانات الدرس غير صحيحة" }, { status: 400 });
  }
  const duration = await resolveLessonVideoDuration(videoUrl, body.videoDurationSeconds);
  if (duration === "INVALID") {
    return NextResponse.json({ error: "مدة الفيديو غير صالحة" }, { status: 400 });
  }

  let titleEn = asText(body.titleEn);
  let fallback = false;
  if (needsEnglishTranslation(titleAr, titleEn)) {
    const result = await translateBatchStrictArToEn([
      { key: "titleEn", text: titleAr, context: "lesson_title" },
    ]);
    titleEn = result.translations.titleEn || titleAr;
    fallback = result.failedKeys.length > 0;
  }

  try {
    const lesson = await createLessonWithNextOrder({
      courseId,
      titleAr,
      titleEn: titleEn ?? titleAr,
      videoUrl,
      subtitleUrl: asText(body.subtitleUrl),
      videoDurationSeconds: duration,
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(lesson, { status: 201, headers });
  } catch (error) {
    if (error instanceof LessonOrderConflictError) {
      return NextResponse.json({ error: "تعذر تحديد ترتيب الدرس، حاول مرة أخرى" }, { status: 409 });
    }
    throw error;
  }
}