"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Loader2,
  Paperclip,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import type { SirajDialogType } from "@/components/ui/SirajDialog";
import { stripSubtitleFormatting, type ExamSourceMode } from "@/lib/ai-exam-generator";
import {
  MAX_SOURCE_FILES_PER_EXAM,
  MAX_TRANSCRIPT_SAVE_CHARS,
  SOURCE_FILE_ACCEPT,
  formatFileSize,
  isTextSourceFile,
  type SavedExamSourceFile,
  type SavedExamSourcePayload,
} from "@/lib/exam-sources";
import { uploadExamSourceFile } from "@/lib/exam-sources-client";

type Notify = (message: string, type?: SirajDialogType, title?: string) => void;

export default function ExamSourcesManager({
  examId,
  initialSource,
  initialFiles,
  onUpdated,
  onRegenerate,
  notify,
}: {
  examId: string;
  initialSource?: {
    sourceMode: string;
    transcriptText: string | null;
    focusInstructions: string | null;
    updatedAt: string;
  } | null;
  initialFiles?: SavedExamSourceFile[];
  onUpdated: () => Promise<void>;
  onRegenerate: () => void;
  notify: Notify;
}) {
  const { t } = useLang();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const normalizeMode = (val?: string): ExamSourceMode =>
    val === "text" || val === "subtitle" || val === "topic" ? val : "text";

  const [open, setOpen] = useState(
    Boolean(initialSource?.transcriptText || (initialFiles && initialFiles.length > 0))
  );
  const [sourceMode, setSourceMode] = useState<ExamSourceMode>(normalizeMode(initialSource?.sourceMode));
  const [transcriptText, setTranscriptText] = useState(initialSource?.transcriptText ?? "");
  const [focusInstructions, setFocusInstructions] = useState(initialSource?.focusInstructions ?? "");
  const [files, setFiles] = useState<SavedExamSourceFile[]>(initialFiles ?? []);
  const [updatedAt, setUpdatedAt] = useState<string | null>(initialSource?.updatedAt ?? null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState("");
  const [loadingFileId, setLoadingFileId] = useState("");

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSourceMode(normalizeMode(initialSource?.sourceMode));
      setTranscriptText(initialSource?.transcriptText ?? "");
      setFocusInstructions(initialSource?.focusInstructions ?? "");
      setFiles(initialFiles ?? []);
      setUpdatedAt(initialSource?.updatedAt ?? null);
      setOpen(Boolean(initialSource?.transcriptText || (initialFiles && initialFiles.length > 0)));
    }, 0);
    return () => window.clearTimeout(id);
  }, [examId, initialSource, initialFiles]);

  const saveTranscript = async () => {
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/exams/${examId}/sources`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceMode,
          transcriptText,
          focusInstructions,
        }),
      });
      const data = (await response.json().catch(() => null)) as (SavedExamSourcePayload & { error?: string }) | null;
      if (!response.ok || !data) {
        throw new Error(data?.error ?? t("تعذر حفظ النص المفرغ.", "Could not save transcript."));
      }
      setUpdatedAt(data.updatedAt);
      setFiles(data.files);
      notify(t("تم حفظ النص المفرغ وملاحظات المصدر.", "Transcript and notes saved."), "success");
      await onUpdated();
    } catch (err) {
      notify(err instanceof Error ? err.message : t("تعذر حفظ النص المفرغ.", "Could not save transcript."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length === 0) return;

    if (files.length + selected.length > MAX_SOURCE_FILES_PER_EXAM) {
      notify(
        t(
          `الحد الأقصى هو ${MAX_SOURCE_FILES_PER_EXAM} ملفًا لكل اختبار.`,
          `Maximum ${MAX_SOURCE_FILES_PER_EXAM} files per exam.`
        ),
        "warning"
      );
      return;
    }

    setUploading(true);
    try {
      const uploadedMeta = [];
      for (const file of selected) {
        uploadedMeta.push(await uploadExamSourceFile(file));
      }

      const response = await fetch(`/api/admin/exams/${examId}/sources/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: uploadedMeta }),
      });
      const data = (await response.json().catch(() => null)) as (SavedExamSourcePayload & { error?: string }) | null;
      if (!response.ok || !data) {
        throw new Error(data?.error ?? t("تعذر تسجيل الملفات المرفوعة.", "Could not save uploaded files."));
      }
      setFiles(data.files);
      setOpen(true);

      if (!transcriptText.trim()) {
        const firstText = uploadedMeta.find((f) => f.extractedText);
        if (firstText?.extractedText) {
          setTranscriptText(stripSubtitleFormatting(firstText.extractedText));
        }
      }

      notify(
        t(`تم رفع وحفظ ${selected.length} ملف بنجاح.`, `Uploaded and saved ${selected.length} file(s).`),
        "success"
      );
      await onUpdated();
    } catch (err) {
      notify(err instanceof Error ? err.message : t("فشل رفع الملف.", "Upload failed."), "error");
    } finally {
      setUploading(false);
    }
  };

  const loadFileIntoTranscript = async (file: SavedExamSourceFile) => {
    setLoadingFileId(file.id);
    try {
      let raw = file.extractedText ?? "";
      if (!raw) {
        const res = await fetch(file.fileUrl);
        if (!res.ok) throw new Error(t("تعذر قراءة الملف من التخزين.", "Could not fetch file."));
        raw = await res.text();
      }
      const cleaned = stripSubtitleFormatting(raw).slice(0, MAX_TRANSCRIPT_SAVE_CHARS);
      if (!cleaned) {
        notify(t("الملف فارغ.", "File is empty."), "warning");
        return;
      }
      setTranscriptText(cleaned);
      setSourceMode("text");
      notify(
        t("تم تحميل نص الملف في خانة التفريغ — اضغط «حفظ النص المفرغ» لاعتماده.", "Loaded file text — click Save to keep changes."),
        "success"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : t("تعذر قراءة الملف.", "Could not read file."), "error");
    } finally {
      setLoadingFileId("");
    }
  };

  const deleteFile = async (file: SavedExamSourceFile) => {
    if (!window.confirm(`${t("حذف الملف المرفق", "Delete attached file")} "${file.fileName}"؟`)) return;
    setDeletingFileId(file.id);
    try {
      const response = await fetch(`/api/admin/exams/${examId}/sources/files/${file.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(data?.error ?? t("تعذر حذف الملف.", "Could not delete file."));
      }
      setFiles((prev) => prev.filter((item) => item.id !== file.id));
      notify(t("تم حذف الملف.", "File deleted."), "success");
      await onUpdated();
    } catch (err) {
      notify(err instanceof Error ? err.message : t("تعذر حذف الملف.", "Could not delete file."), "error");
    } finally {
      setDeletingFileId("");
    }
  };

  const hasContent = transcriptText.trim().length > 0 || files.length > 0;

  return (
    <div className="mb-6 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-start hover:bg-gray-100/70 dark:hover:bg-gray-800/70 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
            {t("النص المفرغ والملفات المرفوعة", "Saved transcript & uploaded files")}
          </span>
          {hasContent && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold shrink-0">
              {files.length > 0
                ? t(`${files.length} ملف`, `${files.length} file(s)`)
                : t("نص محفوظ", "Saved text")}
            </span>
          )}
        </div>
        {open ? <ChevronUp size={16} className="text-gray-500 shrink-0" /> : <ChevronDown size={16} className="text-gray-500 shrink-0" />}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-gray-200 dark:border-gray-700/60 space-y-3 bg-white dark:bg-gray-900">
          <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {updatedAt
                ? t(
                    `آخر حفظ: ${new Date(updatedAt).toLocaleString("ar-DZ")}`,
                    `Last saved: ${new Date(updatedAt).toLocaleString("en-US")}`
                  )
                : t("لم يُحفظ نص مفرغ بعد لهذا الاختبار.", "No transcript saved yet for this exam.")}
            </span>
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors"
            >
              <Sparkles size={13} />
              {t("إعادة صياغة / توليد أسئلة من هذا المصدر", "Regenerate / rephrase from this source")}
            </button>
          </div>

          <textarea
            value={transcriptText}
            onChange={(e) => setTranscriptText(e.target.value)}
            rows={5}
            disabled={saving}
            placeholder={t(
              "احفظ هنا تفريغ الدرس الكامل لتتمكن من إعادة توليد أو صياغة الأسئلة في أي وقت دون إعادة التفريغ.",
              "Save the full lesson transcript here to reuse it anytime without re-transcribing."
            )}
            className="admin-input resize-y text-xs"
          />

          <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
            <span className="text-xs text-gray-500 dark:text-gray-400" dir="ltr">
              {transcriptText.length.toLocaleString("en-US")} / {MAX_TRANSCRIPT_SAVE_CHARS.toLocaleString("en-US")}
            </span>
            <button
              type="button"
              onClick={() => void saveTranscript()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ النص المفرغ", "Save transcript")}
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
              {t("ملاحظات / محاور التركيز المحفوظة", "Saved focus instructions")}
            </label>
            <input
              type="text"
              value={focusInstructions}
              onChange={(e) => setFocusInstructions(e.target.value)}
              disabled={saving}
              placeholder={t("اختياري", "Optional")}
              className="admin-input text-xs"
            />
          </div>

          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-2">
            <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-800 dark:text-gray-200">
                <Paperclip size={13} className="text-emerald-600 dark:text-emerald-400" />
                {t(`الملفات المرفوعة (${files.length})`, `Uploaded files (${files.length})`)}
              </span>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={SOURCE_FILE_ACCEPT}
                  className="hidden"
                  onChange={(e) => void handleUploadFiles(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || files.length >= MAX_SOURCE_FILES_PER_EXAM}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50"
                >
                  {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                  {uploading
                    ? t("جارٍ الرفع...", "Uploading...")
                    : t("رفع ملف (.txt / .srt / .vtt / .md / .pdf)", "Upload file")}
                </button>
              </div>
            </div>

            {files.length > 0 ? (
              <div className="space-y-1.5">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="flex flex min-w-0-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 dark:bg-gray-800 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-medium text-gray-900 dark:text-white truncate max-w-[240px]">
                        {file.fileName}
                      </span>
                      <span className="text-gray-500 dark:text-gray-400 shrink-0" dir="ltr">
                        {formatFileSize(file.sizeBytes)}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5 shrink-0">
                      {isTextSourceFile(file.fileName, file.mimeType) && (
                        <button
                          type="button"
                          onClick={() => void loadFileIntoTranscript(file)}
                          disabled={loadingFileId === file.id}
                          className="px-2 py-1 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-50"
                        >
                          {loadingFileId === file.id ? t("جارٍ التحميل...", "Loading...") : t("تحميل للتفريغ", "Load text")}
                        </button>
                      )}
                      <a
                        href={file.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                      >
                        <ExternalLink size={12} />
                        {t("فتح", "Open")}
                      </a>
                      <button
                        type="button"
                        onClick={() => void deleteFile(file)}
                        disabled={deletingFileId === file.id}
                        className="p-1 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                        aria-label={t("حذف الملف", "Delete file")}
                      >
                        {deletingFileId === file.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("لا توجد ملفات مرفقة بهذا الاختبار بعد.", "No files attached to this exam yet.")}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}