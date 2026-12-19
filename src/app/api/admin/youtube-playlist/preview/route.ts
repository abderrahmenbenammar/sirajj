import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { extractYoutubeId } from "@/lib/certificates/videos";
import {
  YoutubePlaylistError,
  extractYoutubePlaylistId,
  fetchYoutubePlaylist,
} from "@/lib/youtube-playlist";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      url?: unknown;
      courseId?: unknown;
    };

    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    const playlistId = extractYoutubePlaylistId(rawUrl);
    if (!playlistId) {
      return NextResponse.json(
        { error: "الرابط غير صالح. الصق رابط قائمة تشغيل يوتيوب يحتوي على list=." },
        { status: 400 }
      );
    }

    const courseId = typeof body.courseId === "string" ? body.courseId.trim() : "";
    const existingVideoIds = new Set<string>();

    if (courseId) {
      if (!UUID_RE.test(courseId)) {
        return NextResponse.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
      }
      const existingLessons = await prisma.lesson.findMany({
        where: { courseId },
        select: { videoUrl: true },
      });
      for (const lesson of existingLessons) {
        const ytId = extractYoutubeId(lesson.videoUrl);
        if (ytId) existingVideoIds.add(ytId);
      }
    }

    const playlist = await fetchYoutubePlaylist(playlistId);
    const items = playlist.items.map((item) => ({
      ...item,
      alreadyImported: existingVideoIds.has(item.videoId),
    }));

    return NextResponse.json({
      ...playlist,
      items,
      existingCount: items.filter((item) => item.alreadyImported).length,
    });
  } catch (error) {
    if (error instanceof YoutubePlaylistError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/youtube-playlist/preview]", error);
    return NextResponse.json({ error: "تعذر جلب بيانات قائمة التشغيل." }, { status: 500 });
  }
}