"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Languages, Loader2, RefreshCw, Square } from "lucide-react";
import { useLang } from "@/lib/lang-context";

type TableName =
  | "category"
  | "instructor"
  | "course"
  | "lesson"
  | "libraryItem"
  | "exam"
  | "examQuestion"
  | "examQuestionOption"
  | "faq";

type PendingStatus = {
  total: number;
  counts: Partial<Record<TableName, number>>;
};

type BackfillResult = {
  translated: number;
  failed: number;
  remaining: number;
  model: string | null;
};

const TABLE_LABELS: { key: TableName; ar: string; en: string }[] = [
  { key: "category", ar: "تصنيفات", en: "Categories" },
  { key: "instructor", ar: "مدرّسون", en: "Instructors" },
  { key: "course", ar: "دورات", en: "Courses" },
  { key: "lesson", ar: "دروس", en: "Lessons" },
  { key: "libraryItem", ar: "مكتبة", en: "Library" },
  { key: "exam", ar: "اختبارات", en: "Exams" },
  { key: "examQuestion", ar: "أسئلة", en: "Questions" },
  { key: "examQuestionOption", ar: "خيارات", en: "Options" },
  { key: "faq", ar: "أسئلة شائعة", en: "FAQs" },
];

export default function TranslationBackfillCard() {
  const { t } = useLang();
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<TableName, number>>>({});
  const [running, setRunning] = useState(false);
  const [runInitial, setRunInitial] = useState(0);
  const [runDone, setRunDone] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const stopRef = useRef(false);

  const fetchStatus = useCallback(async () => {
    setChecking(true);
    setError("");
    try {
      const response = await fetch("/api/admin/translate-missing");
      const data = (await response.json().catch(() => null)) as (PendingStatus & { error?: string }) | null;
      if (!response.ok || !data || typeof data.total !== "number") {
        throw new Error(data?.error ?? t("تعذر فحص حالة الترجمة", "Could not check translation status"));
      }
      setPending(data.total);
      setCounts(data.counts ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر فحص حالة الترجمة", "Could not check translation status"));
    } finally {
      setChecking(false);
    }
  }, [t]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void fetchStatus(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [fetchStatus]);

  const runBackfill = async () => {
    if (running || pending <= 0) return;
    stopRef.current = false;
    setRunning(true);
    setError("");
    setMessage("");

    const startTotal = pending;
    setRunInitial(startTotal);
    setRunDone(0);

    let done = 0;
    let remaining = startTotal;
    let lastFailed = 0;
    let lastModel: string | null = null;

    try {
      for (let round = 0; round < 50; round += 1) {
        if (stopRef.current) break;
        const response = await fetch("/api/admin/translate-missing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ limit: 25 }),
        });
        const data = (await response.json().catch(() => null)) as (BackfillResult & { error?: string }) | null;
        if (!response.ok || !data || typeof data.translated !== "number") {
          throw new Error(data?.error ?? t("تعذرت ترجمة الدفعة الحالية", "Failed to translate the current batch"));
        }

        done += data.translated;
        lastFailed = data.failed;
        remaining = data.remaining;
        if (data.model) lastModel = data.model;
        setRunDone(done);
        setPending(remaining);

        if (remaining <= 0 || data.translated === 0) break;
      }

      if (stopRef.current) {
        setMessage(t(`تم الإيقاف: تُرجم ${done} حقلًا وبقي ${remaining}.`, `Stopped: translated ${done}, ${remaining} remaining.`));
      } else if (remaining === 0) {
        setMessage(
          t(
            `اكتملت ترجمة ${done} حقلًا بنجاح${lastModel ? ` (${lastModel})` : ""}.`,
            `Successfully translated ${done} field(s)${lastModel ? ` (${lastModel})` : ""}.`
          )
        );
      } else if (done === 0 && lastFailed > 0) {
        setError(
          t(
            `تعذرت ترجمة الدفعة الحالية (${lastFailed} فشل). تحقق من إعداد مفتاح الترجمة أو الحصة ثم أعد المحاولة.`,
            `Could not translate the current batch (${lastFailed} failed). Check the API key/quota and retry.`
          )
        );
      } else {
        setMessage(
          t(
            `تُرجم ${done} حقلًا، وتعذر ${lastFailed}، وبقي ${remaining}.`,
            `Translated ${done}, ${lastFailed} failed, ${remaining} remaining.`
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("حدث خطأ أثناء الترجمة", "An error occurred during translation"));
    } finally {
      setRunning(false);
      await fetchStatus();
    }
  };

  const breakdown = TABLE_LABELS.filter((item) => (counts[item.key] ?? 0) > 0);
  const progressPct = runInitial > 0 ? Math.min(100, Math.round((runDone / runInitial) * 100)) : 0;

  return (
    <section className="mt-6 w-full min-w-0 overflow-hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
        <div className="flex items-start gap-3 min-w-0">
          <span className="shrink-0 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
            <Languages size={18} />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-bold text-gray-900 dark:text-white leading-snug break-words">
              {t("الترجمة التلقائية للإنجليزية", "Automatic English translation")}
            </h2>
            {checking && !running ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t("جارٍ فحص الحقول غير المترجمة...", "Checking untranslated fields...")}
              </p>
            ) : pending === 0 ? (
              <p className="text-sm text-emerald-700 dark:text-emerald-400 flex items-start gap-1.5 min-w-0">
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">
                  {t("جميع الحقول الحالية مترجمة إلى الإنجليزية.", "All current fields are translated to English.")}
                </span>
              </p>
            ) : (
              <p className="text-sm text-gray-600 dark:text-gray-300 break-words">
                {t(`يوجد ${pending} حقلًا بحاجة إلى ترجمة إنجليزية.`, `${pending} field(s) need English translation.`)}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
          <button
            type="button"
            disabled={checking || running}
            onClick={() => void fetchStatus()}
            className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 min-h-11 px-3.5 text-sm font-medium rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors"
            aria-label={t("تحديث الحالة", "Refresh status")}
          >
            <RefreshCw size={15} className={`shrink-0 ${checking ? "animate-spin" : ""}`} />
            <span>{t("تحديث", "Refresh")}</span>
          </button>

          {running ? (
            <button
              type="button"
              onClick={() => { stopRef.current = true; }}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 min-h-11 px-4 text-sm font-semibold rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
            >
              <Square size={14} className="shrink-0" />
              <span>{t("إيقاف", "Stop")}</span>
            </button>
          ) : pending > 0 ? (
            <button
              type="button"
              disabled={checking}
              onClick={() => void runBackfill()}
              className="admin-button sm:w-auto sm:px-5 disabled:opacity-60"
            >
              <Languages size={15} className="shrink-0" />
              <span className="truncate">
                {t(`ترجمة المحتوى السابق (${pending})`, `Translate existing (${pending})`)}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {breakdown.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-4 min-w-0">
          {breakdown.map((item) => (
            <span
              key={item.key}
              className="text-xs sm:text-sm px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 max-w-full"
            >
              {t(item.ar, item.en)}: <span dir="ltr" className="tabular-nums font-medium">{counts[item.key]}</span>
            </span>
          ))}
        </div>
      )}

      {running && (
        <div className="mt-4 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span className="inline-flex items-center gap-2 min-w-0">
              <Loader2 size={14} className="animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{t("جارٍ ترجمة الدفعات...", "Translating batches...")}</span>
            </span>
            <span dir="ltr" className="tabular-nums font-medium">{runDone} / {runInitial} ({progressPct}%)</span>
          </div>
          <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      {message && (
        <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-400 break-words">{message}</p>
      )}
      {error && (
        <p className="mt-3 text-sm text-red-600 dark:text-red-400 break-words">{error}</p>
      )}
    </section>
  );
}