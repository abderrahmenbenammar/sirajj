import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { extractYoutubeId, fetchYoutubeDurations } from "@/lib/certificates/videos";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ courseId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YT_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const MAX_BATCH_SIZE = 50;
const MAX_ORDER_RETRIES = 5;

type IncomingItem = {
  videoId?: unknown;
  titleAr?: unknown;
  durationSeconds?: unknown;
};

type ValidItem = {
  videoId: string;
  titleAr: string;
  clientDuration: number | null;
};

type DurationLookup = Map<string, number | null>;

async function resolveDurations(items: ValidItem[]): Promise<DurationLookup> {
  const result: DurationLookup = new Map();
  const ids = [...new Set(items.map((item) => item.videoId))];
  if (ids.length === 0) return result;

  const cachedRows = await prisma.youtubeVideoDuration.findMany({
    where: { videoId: { in: ids } },
    select: { videoId: true, durationSeconds: true },
  });
  for (const row of cachedRows) {
    result.set(row.videoId, row.durationSeconds);
  }

  const missingIds = ids.filter((id) => !result.has(id));
  const apiKey = (process.env.YOUTUBE_API_KEY ?? "").trim();

  if (missingIds.length > 0 && apiKey) {
    const fetched = await fetchYoutubeDurations(missingIds, apiKey);
    const cacheInserts: Array<{ videoId: string; durationSeconds: number | null }> = [];
    for (const [videoId, seconds] of Array.from(fetched.entries())) {
      result.set(videoId, seconds);
      cacheInserts.push({ videoId, durationSeconds: seconds });
    }
    if (cacheInserts.length > 0) {
      await prisma.youtubeVideoDuration
        .createMany({ data: cacheInserts, skipDuplicates: true })
        .catch((error) => {
          console.error("[import-playlist] duration cache insert failed", error);
        });
    }
  }

  // Fill any still-missing entries from validated preview duration if provided
  for (const item of items) {
    if (!result.has(item.videoId) && item.clientDuration !== null) {
      result.set(item.videoId, item.clientDuration);
    }
  }

  return result;
}

export async function POST(request: Request, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { courseId } = await context.params;
  if (!UUID_RE.test(courseId)) {
    return NextResponse.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true },
  });
  if (!course) {
    return NextResponse.json({ error: "الدورة غير موجودة." }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    items?: unknown;
    autoTranslate?: unknown;
    recalculateDuration?: unknown;
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: "لم تُحدَّد أي دروس للاستيراد." }, { status: 400 });
  }
  if (body.items.length > MAX_BATCH_SIZE) {
    return NextResponse.json(
      { error: `الحد الأقصى للدفعة الواحدة هو ${MAX_BATCH_SIZE} درسًا.` },
      { status: 400 }
    );
  }

  const sanitized: ValidItem[] = [];
  const seenInBatch = new Set<string>();
  let skippedDuplicateCount = 0;

  for (const raw of body.items as IncomingItem[]) {
    const videoId = typeof raw?.videoId === "string" ? raw.videoId.trim() : "";
    const titleAr = typeof raw?.titleAr === "string" ? raw.titleAr.trim().slice(0, 300) : "";
    if (!YT_VIDEO_ID_RE.test(videoId) || !titleAr) {
      return NextResponse.json(
        { error: "بيانات أحد الفيديوهات في الدفعة غير صالحة." },
        { status: 400 }
      );
    }
    if (seenInBatch.has(videoId)) {
      skippedDuplicateCount += 1;
      continue;
    }
    seenInBatch.add(videoId);

    const rawDuration = raw?.durationSeconds;
    const clientDuration =
      typeof rawDuration === "number" &&
      Number.isInteger(rawDuration) &&
      rawDuration >= 0 &&
      rawDuration <= 86400
        ? rawDuration
        : null;

    sanitized.push({ videoId, titleAr, clientDuration });
  }

  const existingLessons = await prisma.lesson.findMany({
    where: { courseId },
    select: { videoUrl: true },
  });
  const existingVideoIds = new Set<string>();
  for (const lesson of existingLessons) {
    const ytId = extractYoutubeId(lesson.videoUrl);
    if (ytId) existingVideoIds.add(ytId);
  }

  const toCreate = sanitized.filter((item) => {
    if (existingVideoIds.has(item.videoId)) {
      skippedDuplicateCount += 1;
      return false;
    }
    return true;
  });

  const autoTranslate = body.autoTranslate !== false;
  const recalculateDuration = body.recalculateDuration === true;

  let createdCount = 0;
  let translationFallbackCount = 0;

  if (toCreate.length > 0) {
    const durations = await resolveDurations(toCreate);

    const titleEnList: string[] = toCreate.map((item) => item.titleAr);
    if (autoTranslate) {
      const translateInputs = toCreate
        .map((item, idx) => ({ idx, text: item.titleAr }))
        .filter((entry) => needsEnglishTranslation(entry.text, null))
        .map((entry) => ({
          key: `t_${entry.idx}`,
          text: entry.text,
          context: "lesson_title" as const,
        }));

      if (translateInputs.length > 0) {
        try {
          const translated = await translateBatchStrictArToEn(translateInputs);
          translationFallbackCount = translated.failedKeys.length;
          for (const input of translateInputs) {
            const idx = Number(input.key.slice(2));
            const value = translated.translations[input.key];
            if (typeof value === "string" && value.trim()) {
              titleEnList[idx] = value.trim();
            }
          }
        } catch (error) {
          console.error("[import-playlist] translation batch failed", error);
          translationFallbackCount = translateInputs.length;
        }
      }
    }

    let inserted = false;
    for (let attempt = 0; attempt <= MAX_ORDER_RETRIES; attempt += 1) {
      try {
        await prisma.$transaction(
          async (tx) => {
            const last = await tx.lesson.findFirst({
              where: { courseId },
              orderBy: { orderIndex: "desc" },
              select: { orderIndex: true },
            });
            const startOrder = (last?.orderIndex ?? 0) + 1;

            await tx.lesson.createMany({
              data: toCreate.map((item, index) => ({
                courseId,
                titleAr: item.titleAr,
                titleEn: titleEnList[index] || item.titleAr,
                orderIndex: startOrder + index,
                videoUrl: `https://www.youtube.com/embed/${item.videoId}?rel=0`,
                videoDurationSeconds: durations.get(item.videoId) ?? null,
              })),
            });
          },
          { maxWait: 15000, timeout: 20000 }
        );
        inserted = true;
        createdCount = toCreate.length;
        break;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          continue;
        }
        throw error;
      }
    }

    if (!inserted) {
      return NextResponse.json(
        { error: "تعذر تحديد ترتيب الدروس بسبب تعديل متزامن. حاول مرة أخرى." },
        { status: 409 }
      );
    }
  }

  let durationSeconds: number | undefined;
  if (recalculateDuration) {
    const allLessons = await prisma.lesson.findMany({
      where: { courseId },
      select: { videoDurationSeconds: true },
    });
    const total = allLessons.reduce(
      (sum, lesson) => sum + (typeof lesson.videoDurationSeconds === "number" ? lesson.videoDurationSeconds : 0),
      0
    );
    durationSeconds = total > 0 ? total : undefined;
    await prisma.course.update({
      where: { id: courseId },
      data: { durationSeconds: total > 0 ? total : null },
    });
  }

  const headers =
    translationFallbackCount > 0 ? { "X-Siraj-Translation-Fallback": "true" } : undefined;

  return NextResponse.json(
    {
      createdCount,
      skippedDuplicateCount,
      translationFallbackCount,
      durationSeconds: durationSeconds ?? null,
    },
    { status: createdCount > 0 ? 201 : 200, headers }
  );
}