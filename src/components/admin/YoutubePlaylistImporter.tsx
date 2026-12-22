"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Link2,
  ListVideo,
  Loader2,
  Plus,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import type { SirajDialogType } from "@/components/ui/SirajDialog";

export type PlaylistPreviewItem = {
  videoId: string;
  position: number;
  title: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  alreadyImported?: boolean;
};

export type PlaylistPreviewData = {
  playlistId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  totalReportedCount: number;
  items: PlaylistPreviewItem[];
  skippedUnavailableCount: number;
  skippedDuplicateCount: number;
  existingCount: number;
  truncated: boolean;
};

export type PlaylistDraftSelection = {
  playlist: PlaylistPreviewData;
  selectedItems: Array<{ videoId: string; titleAr: string; durationSeconds: number | null }>;
  autoTranslate: boolean;
};

export type ImportSummary = {
  createdCount: number;
  skippedDuplicateCount: number;
  translationFallbackCount: number;
};

type Notify = (message: string, type?: SirajDialogType, title?: string) => void;

const IMPORT_CHUNK_SIZE = 20;

export async function importPlaylistItemsInChunks(params: {
  courseId: string;
  items: Array<{ videoId: string; titleAr: string; durationSeconds: number | null }>;
  autoTranslate: boolean;
  recalculateDuration?: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<ImportSummary> {
  const { courseId, items, autoTranslate, recalculateDuration = true, onProgress } = params;
  let createdCount = 0;
  let skippedDuplicateCount = 0;
  let translationFallbackCount = 0;
  const total = items.length;

  for (let i = 0; i < total; i += IMPORT_CHUNK_SIZE) {
    const chunk = items.slice(i, i + IMPORT_CHUNK_SIZE);
    const isLast = i + IMPORT_CHUNK_SIZE >= total;

    const response = await fetch(`/api/admin/courses/${courseId}/import-playlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: chunk,
        autoTranslate,
        recalculateDuration: recalculateDuration && isLast,
      }),
    });

    const data = (await response.json().catch(() => null)) as
      | (ImportSummary & { error?: string })
      | null;

    if (!response.ok || !data) {
      throw new Error(data?.error ?? "تعذر استيراد دفعة من دروس قائمة التشغيل.");
    }

    createdCount += data.createdCount ?? 0;
    skippedDuplicateCount += data.skippedDuplicateCount ?? 0;
    translationFallbackCount += data.translationFallbackCount ?? 0;
    onProgress?.(Math.min(i + chunk.length, total), total);
  }

  return { createdCount, skippedDuplicateCount, translationFallbackCount };
}

function formatDuration(seconds: number | null): string {
  if (typeof seconds !== "number" || seconds <= 0) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function YoutubePlaylistImporter({
  mode,
  courseId,
  onImported,
  onDraftChange,
  onFillMetadata,
  notify,
}: {
  mode: "course-editor" | "new-course";
  courseId?: string;
  onImported?: () => Promise<void>;
  onDraftChange?: (draft: PlaylistDraftSelection | null) => void;
  onFillMetadata?: (meta: { title: string; channelTitle: string }) => void;
  notify: Notify;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<PlaylistPreviewData | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [recalculateDuration, setRecalculateDuration] = useState(true);
  const [importing, setImporting] = useState(false);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [error, setError] = useState("");

  const emitDraft = (
    nextPreview: PlaylistPreviewData | null,
    nextSelectedIds: string[],
    nextAutoTranslate: boolean
  ) => {
    if (mode !== "new-course" || !onDraftChange) return;
    if (!nextPreview || nextSelectedIds.length === 0) {
      onDraftChange(null);
      return;
    }
    const idSet = new Set(nextSelectedIds);
    const selectedItems = nextPreview.items
      .filter((item) => idSet.has(item.videoId))
      .map((item) => ({
        videoId: item.videoId,
        titleAr: item.title,
        durationSeconds: item.durationSeconds,
      }));
    onDraftChange({
      playlist: nextPreview,
      selectedItems,
      autoTranslate: nextAutoTranslate,
    });
  };

  const handleFetch = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setError(t("الصق رابط قائمة تشغيل يوتيوب أولًا.", "Paste a YouTube playlist URL first."));
      return;
    }

    setLoading(true);
    setError("");
    setPreview(null);
    setSelectedIds([]);
    emitDraft(null, [], autoTranslate);

    try {
      const response = await fetch("/api/admin/youtube-playlist/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          ...(mode === "course-editor" && courseId ? { courseId } : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | (PlaylistPreviewData & { error?: string })
        | null;

      if (!response.ok || !data || !Array.isArray(data.items)) {
        throw new Error(data?.error ?? t("تعذر جلب قائمة التشغيل.", "Could not load playlist."));
      }

      const defaultSelected = data.items
        .filter((item) => !item.alreadyImported)
        .map((item) => item.videoId);

      setPreview(data);
      setSelectedIds(defaultSelected);
      emitDraft(data, defaultSelected, autoTranslate);

      if (mode === "new-course" && onFillMetadata) {
        onFillMetadata({ title: data.title, channelTitle: data.channelTitle });
      }

      if (data.items.length === 0) {
        setError(t("القائمة لا تحتوي على فيديوهات متاحة للاستيراد.", "This playlist has no available videos."));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر جلب قائمة التشغيل.", "Could not load playlist."));
    } finally {
      setLoading(false);
    }
  };

  const toggleItem = (videoId: string) => {
    if (!preview) return;
    const item = preview.items.find((entry) => entry.videoId === videoId);
    if (item?.alreadyImported) return;
    const next = selectedIds.includes(videoId)
      ? selectedIds.filter((id) => id !== videoId)
      : [...selectedIds, videoId];
    setSelectedIds(next);
    emitDraft(preview, next, autoTranslate);
  };

  const selectAllAvailable = () => {
    if (!preview) return;
    const next = preview.items.filter((item) => !item.alreadyImported).map((item) => item.videoId);
    setSelectedIds(next);
    emitDraft(preview, next, autoTranslate);
  };

  const clearSelection = () => {
    setSelectedIds([]);
    emitDraft(preview, [], autoTranslate);
  };

  const toggleAutoTranslate = (checked: boolean) => {
    setAutoTranslate(checked);
    emitDraft(preview, selectedIds, checked);
  };

  const handleClearPreview = () => {
    setPreview(null);
    setSelectedIds([]);
    setUrl("");
    setError("");
    emitDraft(null, [], autoTranslate);
  };

  const handleImportNow = async () => {
    if (mode !== "course-editor" || !courseId || !preview || selectedIds.length === 0 || importing) {
      return;
    }

    const idSet = new Set(selectedIds);
    const itemsToImport = preview.items
      .filter((item) => !item.alreadyImported && idSet.has(item.videoId))
      .map((item) => ({
        videoId: item.videoId,
        titleAr: item.title,
        durationSeconds: item.durationSeconds,
      }));

    if (itemsToImport.length === 0) return;

    setImporting(true);
    setError("");
    setProgressDone(0);
    setProgressTotal(itemsToImport.length);

    try {
      const summary = await importPlaylistItemsInChunks({
        courseId,
        items: itemsToImport,
        autoTranslate,
        recalculateDuration,
        onProgress: (done, total) => {
          setProgressDone(done);
          setProgressTotal(total);
        },
      });

      const baseMsg = t(
        `تمت إضافة ${summary.createdCount} درسًا من قائمة التشغيل`,
        `Imported ${summary.createdCount} lesson(s) from playlist`
      );
      const dupMsg =
        summary.skippedDuplicateCount > 0
          ? t(` (تُجوهِل ${summary.skippedDuplicateCount} مكرّر)`, ` (${summary.skippedDuplicateCount} duplicate skipped)`)
          : "";
      const trMsg =
        summary.translationFallbackCount > 0
          ? t(
              ` — تعذرت ترجمة ${summary.translationFallbackCount} عنوانًا، يمكنك إكمالها من لوحة التحكم.`,
              ` — ${summary.translationFallbackCount} title(s) skipped translation; backfill them from the dashboard.`
            )
          : "";

      notify(`${baseMsg}${dupMsg}${trMsg}`, summary.translationFallbackCount > 0 ? "warning" : "success");
      setPreview(null);
      setSelectedIds([]);
      setUrl("");
      setOpen(false);
      await onImported?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : t("تعذر استيراد الدروس.", "Could not import lessons.");
      setError(message);
      notify(message, "error");
    } finally {
      setImporting(false);
    }
  };

  const selectedDurationSeconds = preview
    ? preview.items
        .filter((item) => selectedIds.includes(item.videoId))
        .reduce((sum, item) => sum + (item.durationSeconds ?? 0), 0)
    : 0;

  const progressPct = progressTotal > 0 ? Math.min(100, Math.round((progressDone / progressTotal) * 100)) : 0;

  return (
    <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-start hover:bg-emerald-50/80 dark:hover:bg-emerald-950/30 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0 w-9 h-9 rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <ListVideo size={18} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              {mode === "new-course"
                ? t("استيراد الدورة من قائمة تشغيل يوتيوب (اختياري)", "Import course from a YouTube playlist (optional)")
                : t("استيراد الدروس من قائمة تشغيل يوتيوب", "Import lessons from a YouTube playlist")}
              {mode === "new-course" && selectedIds.length > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                  {t(`${selectedIds.length} درس محدد`, `${selectedIds.length} selected`)}
                </span>
              )}
            </p>
            <p className="text-xs text-gray-600 dark:text-gray-400 truncate">
              {t(
                "الصق رابط قائمة التشغيل لجلب كل الفيديوهات بالترتيب مع مددها تلقائيًا.",
                "Paste a playlist URL to fetch all videos in order with durations automatically."
              )}
            </p>
          </div>
        </div>
        {open ? (
          <ChevronUp size={18} className="shrink-0 text-gray-500" />
        ) : (
          <ChevronDown size={18} className="shrink-0 text-gray-500" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-emerald-200/60 dark:border-emerald-900/40 space-y-3 bg-white dark:bg-gray-900">
          <div className="flex flex-col sm:flex min-w-0-row sm:items-stretch gap-2">
            <div className="relative flex-1 min-w-0" dir="ltr">
              <Link2 size={15} className="absolute top-1/2 -translate-y-1/2 left-3 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleFetch();
                  }
                }}
                placeholder="https://www.youtube.com/playlist?list=PL..."
                className="admin-input w-full"
                style={{ paddingLeft: "2.25rem", paddingRight: "0.875rem" }}
                dir="ltr"
                disabled={loading || importing}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleFetch()}
              disabled={loading || importing || !url.trim()}
              className="inline-flex items-center justify-center gap-2 shrink-0 w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <ListVideo size={15} />}
              {loading ? t("جارٍ الجلب...", "Fetching...") : t("جلب القائمة", "Fetch playlist")}
            </button>
          </div>

          {error && (
            <div className="flex min-w-0 items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {preview && (
            <div className="space-y-3">
              <div className="flex flex min-w-0-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/80 p-3">
                <div className="flex items-center gap-3 min-w-0">
                  {preview.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={preview.thumbnailUrl}
                      alt=""
                      className="w-20 h-12 rounded-lg object-cover shrink-0 border border-gray-200 dark:border-gray-700"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                      {preview.title || preview.playlistId}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {preview.channelTitle ? `${preview.channelTitle} · ` : ""}
                      {t(`${preview.items.length} فيديو متاح`, `${preview.items.length} available`)}
                      {selectedDurationSeconds > 0
                        ? ` · ${formatDuration(selectedDurationSeconds)}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex min-w-0-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllAvailable}
                    disabled={importing}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    {t("تحديد الكل", "Select all")}
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={importing}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    {t("إلغاء التحديد", "Clear")}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearPreview}
                    disabled={importing}
                    className="px-2.5 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    {t("إزالة القائمة", "Remove")}
                  </button>
                </div>
              </div>

              {(preview.skippedUnavailableCount > 0 ||
                preview.skippedDuplicateCount > 0 ||
                preview.existingCount > 0 ||
                preview.truncated) && (
                <div className="flex flex min-w-0-wrap gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-3 py-2">
                  {preview.existingCount > 0 && (
                    <span>{t(`مضاف مسبقًا: ${preview.existingCount}`, `Already in course: ${preview.existingCount}`)}</span>
                  )}
                  {preview.skippedUnavailableCount > 0 && (
                    <span>{t(`محذوف/خاص: ${preview.skippedUnavailableCount}`, `Unavailable: ${preview.skippedUnavailableCount}`)}</span>
                  )}
                  {preview.skippedDuplicateCount > 0 && (
                    <span>{t(`مكرّر داخل القائمة: ${preview.skippedDuplicateCount}`, `Duplicates: ${preview.skippedDuplicateCount}`)}</span>
                  )}
                  {preview.truncated && (
                    <span>{t("تم جلب أول 500 فيديو فقط.", "Capped at the first 500 videos.")}</span>
                  )}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800">
                {preview.items.map((item) => {
                  const isChecked = selectedIds.includes(item.videoId);
                  const isDisabled = Boolean(item.alreadyImported) || importing;
                  const durLabel = formatDuration(item.durationSeconds);

                  return (
                    <label
                      key={item.videoId}
                      className={`flex items-center gap-3 px-3 py-2.5 text-sm transition-colors ${
                        item.alreadyImported
                          ? "bg-gray-50 dark:bg-gray-800/50 opacity-60 cursor-not-allowed"
                          : "hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isDisabled}
                        onChange={() => toggleItem(item.videoId)}
                        className="w-4 h-4 accent-emerald-600 shrink-0"
                      />
                      <span className="shrink-0 w-7 text-xs font-semibold text-gray-400 text-center" dir="ltr">
                        {item.position}
                      </span>
                      <span className="min-w-0 flex-1 text-gray-900 dark:text-white truncate">
                        {item.title}
                      </span>
                      {item.alreadyImported ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 size={12} />
                          {t("مضاف", "Added")}
                        </span>
                      ) : durLabel ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400" dir="ltr">
                          <Clock size={12} />
                          {durLabel}
                        </span>
                      ) : null}
                    </label>
                  );
                })}
              </div>

              <div className="flex flex min-w-0-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-600 dark:text-gray-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoTranslate}
                    disabled={importing}
                    onChange={(e) => toggleAutoTranslate(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  {t(
                    "ترجمة عناوين الدروس تلقائيًا إلى الإنجليزية عند الاستيراد",
                    "Auto-translate lesson titles to English during import"
                  )}
                </label>

                {mode === "course-editor" && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recalculateDuration}
                      disabled={importing}
                      onChange={(e) => setRecalculateDuration(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    {t(
                      "تحديث إجمالي مدة الدورة تلقائيًا",
                      "Recalculate total course duration automatically"
                    )}
                  </label>
                )}
              </div>

              {importing && (
                <div className="space-y-1.5">
                  <div className="flex min-w-0 items-center justify-between text-xs text-gray-600 dark:text-gray-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 size={13} className="animate-spin text-emerald-600" />
                      {t("جارٍ إضافة الدروس...", "Importing lessons...")}
                    </span>
                    <span dir="ltr">
                      {progressDone} / {progressTotal} ({progressPct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {mode === "course-editor" ? (
                <div className="flex min-w-0 items-center justify-end">
                  <button
                    type="button"
                    disabled={importing || selectedIds.length === 0}
                    onClick={() => void handleImportNow()}
                    className="inline-flex items-center justify-center gap-2 shrink-0 w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {importing ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                    {t(
                      `إضافة الدروس المحددة (${selectedIds.length})`,
                      `Import selected lessons (${selectedIds.length})`
                    )}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {selectedIds.length > 0
                    ? t(
                        `سيُضاف ${selectedIds.length} درسًا تلقائيًا إلى الدورة فور الضغط على «حفظ الدورة».`,
                        `${selectedIds.length} lesson(s) will be imported automatically when you save the course.`
                      )
                    : t(
                        "لم يُحدَّد أي درس من القائمة بعد.",
                        "No lessons from the playlist are selected yet."
                      )}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}