"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Link2, Loader2, Trash2, X } from "lucide-react";
import type { BuilderQuestion } from "@/components/admin/types";

type ImportedOption = { optionTextAr: string; isCorrect: boolean };
type ImportedDraft = {
  id: string;
  questionTextAr: string;
  points: string;
  options: ImportedOption[];
};

interface GeminiExamImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (questions: BuilderQuestion[], mode: "replace" | "append") => void;
  hasExistingQuestions: boolean;
  t: (ar: string, en: string) => string;
  notify: (message: string, type: "success" | "error" | "warning") => void;
}

const makeId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `imp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

export default function GeminiExamImportModal({
  open,
  onClose,
  onImport,
  hasExistingQuestions,
  t,
  notify,
}: GeminiExamImportModalProps) {
  const [tab, setTab] = useState<"link" | "paste">("link");
  const [url, setUrl] = useState("");
  const [rawText, setRawText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [detectedTitle, setDetectedTitle] = useState("");
  const [drafts, setDrafts] = useState<ImportedDraft[] | null>(null);
  const [mode, setMode] = useState<"replace" | "append">("replace");

  if (!open) return null;

  const resetAll = () => {
    setError("");
    setWarnings([]);
    setDetectedTitle("");
    setDrafts(null);
  };

  const handleClose = () => {
    if (loading) return;
    resetAll();
    onClose();
  };

  const handleFetchAndParse = async () => {
    setError("");
    if (tab === "link" && !url.trim()) {
      setError(t("ألصق رابط مشاركة Gemini أولًا.", "Paste a Gemini share link first."));
      return;
    }
    if (tab === "paste" && !rawText.trim()) {
      setError(t("ألصق نص الاختبار أو JSON أولًا.", "Paste the quiz text or JSON first."));
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/admin/exams/import-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tab === "link" ? { url: url.trim() } : { rawText: rawText.trim() }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        code?: string;
        detectedTitleAr?: string;
        warnings?: string[];
        questions?: Array<{
          questionTextAr: string;
          points: number;
          options: ImportedOption[];
        }>;
      } | null;

      if (!response.ok || !data?.questions) {
        const msg = data?.error ?? t("تعذر استيراد الاختبار.", "Could not import exam.");
        setError(msg);
        if (data?.code === "FETCH_FAILED" || data?.code === "EMPTY_CONTENT") {
          setTab("paste");
        }
        return;
      }

      setDetectedTitle(data.detectedTitleAr ?? "");
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setDrafts(
        data.questions.map((q) => ({
          id: makeId(),
          questionTextAr: q.questionTextAr,
          points: String(q.points || 1),
          options: q.options.map((opt) => ({ optionTextAr: opt.optionTextAr, isCorrect: Boolean(opt.isCorrect) })),
        }))
      );
      setMode(hasExistingQuestions ? "append" : "replace");
    } catch {
      setError(t("حدث خطأ في الاتصال بالخادم.", "Network error while contacting the server."));
    } finally {
      setLoading(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<ImportedDraft>) => {
    setDrafts((prev) => (prev ? prev.map((q) => (q.id === id ? { ...q, ...patch } : q)) : prev));
  };

  const updateOptionText = (qId: string, optIndex: number, text: string) => {
    setDrafts((prev) =>
      prev
        ? prev.map((q) =>
            q.id === qId
              ? { ...q, options: q.options.map((o, i) => (i === optIndex ? { ...o, optionTextAr: text } : o)) }
              : q
          )
        : prev
    );
  };

  const selectCorrect = (qId: string, optIndex: number) => {
    setDrafts((prev) =>
      prev
        ? prev.map((q) =>
            q.id === qId
              ? { ...q, options: q.options.map((o, i) => ({ ...o, isCorrect: i === optIndex })) }
              : q
          )
        : prev
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => (prev ? prev.filter((q) => q.id !== id) : prev));
  };

  const handleConfirm = () => {
    if (!drafts || drafts.length === 0) return;

    const converted: BuilderQuestion[] = drafts.map((d) => ({
      id: makeId(),
      textAr: d.questionTextAr.trim(),
      textEn: "",
      points: String(Math.max(1, Number.parseInt(d.points, 10) || 1)),
      options: d.options.map((opt) => ({
        textAr: opt.optionTextAr.trim(),
        textEn: "",
        isCorrect: opt.isCorrect,
      })),
    }));

    const missing = converted.filter((q) => q.options.filter((o) => o.isCorrect).length !== 1).length;
    onImport(converted, mode);
    if (missing > 0) {
      notify(
        t(`تم الاستيراد مع ${missing} سؤال يحتاج تحديد الإجابة الصحيحة.`, `Imported with ${missing} question(s) missing a selected answer.`),
        "warning"
      );
    }
    resetAll();
    onClose();
  };

  const missingCount = drafts ? drafts.filter((d) => d.options.filter((o) => o.isCorrect).length !== 1).length : 0;

  return (
    <div className="fixed inset-0 z-50 flex min-w-0 items-center justify-center bg-black/55 backdrop-blur-sm p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex min-w-0-col rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex min-w-0 items-center justify-between gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
              <Link2 size={18} />
            </span>
            <div>
              <h2 className="font-bold text-gray-900 dark:text-white text-base">
                {t("استيراد اختبار من Gemini", "Import exam from Gemini")}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("أدخل رابط مشاركة عام أو الصق نص الاختبار لمراجعته قبل الحفظ.", "Enter a public share link or paste quiz text to review before saving.")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            aria-label={t("إغلاق", "Close")}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-w-0-1 overflow-y-auto p-5 space-y-4">
          {!drafts ? (
            <>
              <div className="grid grid min-w-0-cols-2 gap-2 p-1 rounded-xl bg-gray-100 dark:bg-gray-800">
                <button
                  type="button"
                  onClick={() => { setTab("link"); setError(""); }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-sm font-medium transition ${
                    tab === "link"
                      ? "bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
                      : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                  }`}
                >
                  <Link2 size={15} />
                  {t("رابط مشاركة Gemini", "Gemini share link")}
                </button>
                <button
                  type="button"
                  onClick={() => { setTab("paste"); setError(""); }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-sm font-medium transition ${
                    tab === "paste"
                      ? "bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
                      : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                  }`}
                >
                  <FileText size={15} />
                  {t("لصق النص / JSON مباشرة", "Paste text / JSON")}
                </button>
              </div>

              {tab === "link" ? (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    {t("رابط المحادثة المُشارَكة", "Shared conversation URL")}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://share.gemini.google/..."
                    className="admin-input font-mono text-sm"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t(
                      "يجب أن تكون المحادثة مُشارَكة برابط عام من Gemini. إن تعذّر الجلب يمكنك التبديل إلى تبويب اللصق المباشر.",
                      "The conversation must be shared publicly in Gemini. If fetching fails, switch to the paste tab."
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    {t("نص الاختبار أو JSON المنسوخ من Gemini", "Quiz text or JSON copied from Gemini")}
                  </label>
                  <textarea
                    rows={10}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={t("ألصق هنا الأسئلة والخيارات مع الإجابات الصحيحة، أو كود JSON...", "Paste questions, options, and correct answers here, or JSON...")}
                    className="admin-input text-sm leading-relaxed"
                  />
                </div>
              )}

              {error && (
                <div className="flex min-w-0 items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-3 text-sm text-red-700 dark:text-red-300">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex flex min-w-0-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2 text-sm text-emerald-800 dark:text-emerald-300 font-medium">
                  <CheckCircle2 size={17} />
                  <span>
                    {t(`تم استخراج ${drafts.length} سؤال`, `Extracted ${drafts.length} questions`)}
                    {detectedTitle ? ` — ${detectedTitle}` : ""}
                  </span>
                </div>
                {missingCount > 0 && (
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    {t(`${missingCount} بدون إجابة محددة`, `${missingCount} missing answer`)}
                  </span>
                )}
              </div>

              {warnings.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                  {warnings.map((w, idx) => (
                    <div key={idx} className="flex min-w-0 items-start gap-1.5">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {hasExistingQuestions && (
                <div className="flex flex min-w-0-wrap items-center gap-4 text-sm text-gray-700 dark:text-gray-300 px-1">
                  <span className="font-medium">{t("طريقة الإضافة:", "Insert mode:")}</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="gemini-import-mode"
                      checked={mode === "append"}
                      onChange={() => setMode("append")}
                    />
                    {t("إضافة للأسئلة الحالية", "Append to existing")}
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="gemini-import-mode"
                      checked={mode === "replace"}
                      onChange={() => setMode("replace")}
                    />
                    {t("استبدال الأسئلة الحالية", "Replace existing")}
                  </label>
                </div>
              )}

              <div className="space-y-3">
                {drafts.map((q, qIdx) => {
                  const hasSingleCorrect = q.options.filter((o) => o.isCorrect).length === 1;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-4 space-y-3 ${
                        hasSingleCorrect
                          ? "border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/40"
                          : "border-amber-400 dark:border-amber-600 bg-amber-50/40 dark:bg-amber-950/20"
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <span className="shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold mt-1">
                          {qIdx + 1}
                        </span>
                        <textarea
                          rows={2}
                          value={q.questionTextAr}
                          onChange={(e) => updateDraft(q.id, { questionTextAr: e.target.value })}
                          className="admin-input flex-1 text-sm"
                        />
                        <div className="flex flex min-w-0-col items-end gap-1.5 shrink-0">
                          <label className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                            {t("الدرجة", "Pts")}
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={q.points}
                              onChange={(e) => updateDraft(q.id, { points: e.target.value })}
                              className="w-14 px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-center text-xs"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => removeDraft(q.id)}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title={t("حذف السؤال", "Remove question")}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      <div className="grid sm:grid min-w-0-cols-2 gap-2 ps-8">
                        {q.options.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
                              opt.isCorrect
                                ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30"
                                : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={opt.isCorrect}
                              onChange={() => selectCorrect(q.id, optIdx)}
                              className="accent-emerald-600 cursor-pointer shrink-0"
                              title={t("الإجابة الصحيحة", "Correct answer")}
                            />
                            <input
                              type="text"
                              value={opt.optionTextAr}
                              onChange={(e) => updateOptionText(q.id, optIdx, e.target.value)}
                              className="flex-1 bg-transparent text-sm focus:outline-none text-gray-900 dark:text-gray-100"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex min-w-0-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900">
          {!drafts ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="px-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleFetchAndParse()}
                disabled={loading}
                className="admin-button sm:w-auto sm:px-6 inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading && <Loader2 size={16} className="animate-spin" />}
                {loading ? t("جارٍ الجلب والتحليل...", "Fetching & parsing...") : t("جلب وتحليل الأسئلة", "Fetch & parse questions")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setDrafts(null)}
                className="px-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                {t("رجوع", "Back")}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={drafts.length === 0}
                className="admin-button sm:w-auto sm:px-6 disabled:opacity-60"
              >
                {t(`إدراج ${drafts.length} سؤال في النموذج`, `Insert ${drafts.length} questions`)}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}