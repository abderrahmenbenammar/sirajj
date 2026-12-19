import { prisma } from "@/lib/prisma";
import { fetchYoutubeDurations } from "@/lib/certificates/videos";

const YT_API_V3 = "https://www.googleapis.com/youtube/v3";
const YT_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const BARE_PLAYLIST_ID_RE = /^(PL|UU|FL|OLAK5uy_)[A-Za-z0-9_-]{10,120}$/;
const MAX_PLAYLIST_PAGES = 10; // up to 500 videos per import
const REQUEST_TIMEOUT_MS = 15000;

export class YoutubePlaylistError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "YoutubePlaylistError";
    this.code = code;
    this.status = status;
  }
}

export type YoutubePlaylistVideo = {
  videoId: string;
  position: number;
  title: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
};

export type YoutubePlaylistData = {
  playlistId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  totalReportedCount: number;
  items: YoutubePlaylistVideo[];
  skippedUnavailableCount: number;
  skippedDuplicateCount: number;
  truncated: boolean;
};

type ThumbSet = {
  high?: { url?: string };
  medium?: { url?: string };
  standard?: { url?: string };
  default?: { url?: string };
};

type YoutubeApiErrorBody = {
  error?: {
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
};

function pickThumbnail(thumbs?: ThumbSet): string | null {
  return (
    thumbs?.high?.url ??
    thumbs?.medium?.url ??
    thumbs?.standard?.url ??
    thumbs?.default?.url ??
    null
  );
}

export function extractYoutubePlaylistId(rawInput: string): string | null {
  const input = (rawInput ?? "").trim();
  if (!input) return null;

  if (BARE_PLAYLIST_ID_RE.test(input)) {
    return input;
  }

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const isYoutubeHost =
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtu.be" ||
    host === "youtube-nocookie.com";

  if (!isYoutubeHost) return null;

  const listId = (parsed.searchParams.get("list") ?? "").trim();
  if (!listId || !PLAYLIST_ID_RE.test(listId)) return null;
  return listId;
}

function mapYoutubeApiError(status: number, body: YoutubeApiErrorBody | null): YoutubePlaylistError {
  const reason = body?.error?.errors?.[0]?.reason ?? "";

  if (reason === "playlistNotFound") {
    return new YoutubePlaylistError("not_found", "قائمة التشغيل غير موجودة أو أنها خاصة أو محذوفة.", 404);
  }
  if (reason === "playlistItemsNotAccessible") {
    return new YoutubePlaylistError("private", "قائمة التشغيل خاصة ولا يمكن الوصول إلى محتواها.", 403);
  }
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
    return new YoutubePlaylistError("quota_exceeded", "تم تجاوز الحصة اليومية لواجهة يوتيوب. حاول مرة أخرى لاحقًا.", 429);
  }
  if (reason === "keyInvalid") {
    return new YoutubePlaylistError("invalid_key", "مفتاح YOUTUBE_API_KEY غير صالح.", 500);
  }
  if (reason === "accessNotConfigured") {
    return new YoutubePlaylistError("api_disabled", "واجهة YouTube Data API v3 غير مفعّلة لهذا المفتاح.", 500);
  }
  if (status === 404) {
    return new YoutubePlaylistError("not_found", "قائمة التشغيل غير موجودة أو أنها خاصة.", 404);
  }
  if (status === 403) {
    return new YoutubePlaylistError("forbidden", "تعذر الوصول إلى قائمة التشغيل من يوتيوب.", 403);
  }
  return new YoutubePlaylistError("api_error", "تعذر جلب بيانات قائمة التشغيل من يوتيوب.", 502);
}

async function fetchYoutubeJson<T>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new YoutubePlaylistError("network_error", "تعذر الاتصال بواجهة يوتيوب. حاول مرة أخرى.", 502);
  }

  const body = (await response.json().catch(() => null)) as (T & YoutubeApiErrorBody) | null;
  if (!response.ok) {
    console.error("[youtube-playlist] API request failed", response.status, body?.error?.errors?.[0]?.reason);
    throw mapYoutubeApiError(response.status, body);
  }
  if (!body) {
    throw new YoutubePlaylistError("invalid_response", "استجابة غير صالحة من واجهة يوتيوب.", 502);
  }
  return body;
}

type DurationMap = Map<string, number | null>;

async function resolveDurationsWithCache(
  videoIds: string[],
  apiKey: string
): Promise<DurationMap> {
  const result = new Map<string, number | null>();
  const uniqueIds = [...new Set(videoIds)].filter((id) => YT_VIDEO_ID_RE.test(id));
  if (uniqueIds.length === 0) return result;

  const cachedRows = await prisma.youtubeVideoDuration.findMany({
    where: { videoId: { in: uniqueIds } },
    select: { videoId: true, durationSeconds: true },
  });

  for (const row of cachedRows) {
    result.set(row.videoId, row.durationSeconds);
  }

  const missingIds = uniqueIds.filter((id) => !result.has(id));
  if (missingIds.length === 0) return result;

  const fetched = await fetchYoutubeDurations(missingIds, apiKey);
  const toInsert: Array<{ videoId: string; durationSeconds: number | null }> = [];

  for (const [videoId, durationSeconds] of Array.from(fetched.entries())) {
    result.set(videoId, durationSeconds);
    toInsert.push({ videoId, durationSeconds });
  }

  if (toInsert.length > 0) {
    await prisma.youtubeVideoDuration
      .createMany({ data: toInsert, skipDuplicates: true })
      .catch((error) => {
        console.error("[youtube-playlist] duration cache insert failed", error);
      });
  }

  return result;
}

export async function fetchYoutubePlaylist(playlistId: string): Promise<YoutubePlaylistData> {
  if (!PLAYLIST_ID_RE.test(playlistId)) {
    throw new YoutubePlaylistError("invalid_id", "رابط أو معرّف قائمة التشغيل غير صالح.", 400);
  }
  if (playlistId === "WL" || playlistId === "LL") {
    throw new YoutubePlaylistError(
      "unsupported_playlist",
      "لا يمكن استيراد قوائم «المشاهدة لاحقًا» أو «الفيديوهات المعجب بها» لأنها خاصة.",
      400
    );
  }

  const apiKey = (process.env.YOUTUBE_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new YoutubePlaylistError("no_api_key", "مفتاح YOUTUBE_API_KEY غير مضبوط في إعدادات الخادم.", 500);
  }

  // 1. Fetch playlist metadata
  const metaUrl = `${YT_API_V3}/playlists?part=snippet,contentDetails&id=${encodeURIComponent(playlistId)}&key=${encodeURIComponent(apiKey)}`;
  const metaBody = await fetchYoutubeJson<{
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        channelTitle?: string;
        thumbnails?: ThumbSet;
      };
      contentDetails?: {
        itemCount?: number;
      };
    }>;
  }>(metaUrl);

  const meta = metaBody.items?.[0];
  if (!meta) {
    throw new YoutubePlaylistError("not_found", "قائمة التشغيل غير موجودة أو أنها خاصة.", 404);
  }

  // 2. Fetch playlist items across pages
  const rawItems: Array<{
    videoId: string;
    position: number;
    title: string;
    thumbnailUrl: string | null;
    publishedAt: string | null;
  }> = [];

  const seenIds = new Set<string>();
  let skippedUnavailableCount = 0;
  let skippedDuplicateCount = 0;
  let pageToken = "";

  for (let page = 0; page < MAX_PLAYLIST_PAGES; page += 1) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
    const itemsUrl =
      `${YT_API_V3}/playlistItems?part=snippet,contentDetails,status&maxResults=50` +
      `&playlistId=${encodeURIComponent(playlistId)}${tokenParam}&key=${encodeURIComponent(apiKey)}`;

    const pageBody = await fetchYoutubeJson<{
      nextPageToken?: string;
      items?: Array<{
        snippet?: {
          title?: string;
          position?: number;
          thumbnails?: ThumbSet;
          publishedAt?: string;
        };
        contentDetails?: {
          videoId?: string;
          videoPublishedAt?: string;
        };
        status?: {
          privacyStatus?: string;
        };
      }>;
    }>(itemsUrl);

    for (const item of pageBody.items ?? []) {
      const videoId = (item.contentDetails?.videoId ?? "").trim();
      const title = (item.snippet?.title ?? "").trim();
      const privacy = item.status?.privacyStatus ?? "";

      if (
        !YT_VIDEO_ID_RE.test(videoId) ||
        !title ||
        title === "Deleted video" ||
        title === "Private video" ||
        privacy === "private"
      ) {
        skippedUnavailableCount += 1;
        continue;
      }

      if (seenIds.has(videoId)) {
        skippedDuplicateCount += 1;
        continue;
      }
      seenIds.add(videoId);

      rawItems.push({
        videoId,
        position: typeof item.snippet?.position === "number" ? item.snippet.position : rawItems.length,
        title,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        publishedAt: item.contentDetails?.videoPublishedAt ?? item.snippet?.publishedAt ?? null,
      });
    }

    pageToken = pageBody.nextPageToken ?? "";
    if (!pageToken) break;
  }

  rawItems.sort((a, b) => a.position - b.position);

  // 3. Resolve durations via cache + YouTube videos.list
  const durations = await resolveDurationsWithCache(
    rawItems.map((item) => item.videoId),
    apiKey
  );

  const items: YoutubePlaylistVideo[] = rawItems.map((item, idx) => ({
    videoId: item.videoId,
    position: idx + 1,
    title: item.title,
    durationSeconds: durations.get(item.videoId) ?? null,
    thumbnailUrl: item.thumbnailUrl,
    publishedAt: item.publishedAt,
  }));

  return {
    playlistId,
    title: (meta.snippet?.title ?? "").trim(),
    channelTitle: (meta.snippet?.channelTitle ?? "").trim(),
    thumbnailUrl: pickThumbnail(meta.snippet?.thumbnails),
    totalReportedCount: meta.contentDetails?.itemCount ?? items.length,
    items,
    skippedUnavailableCount,
    skippedDuplicateCount,
    truncated: Boolean(pageToken),
  };
}