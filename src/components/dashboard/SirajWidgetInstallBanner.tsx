"use client";

import { useCallback, useEffect, useState } from "react";
import { LayoutGrid, RefreshCw, Sparkles } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import {
  getSirajWidgetStatus,
  isSirajWidgetAvailable,
  requestPinSirajWidget,
  syncSirajWidgetNow,
  type SirajWidgetStatus,
} from "@/lib/siraj-widget";

export default function SirajWidgetInstallBanner() {
  const { t } = useLang();
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState<SirajWidgetStatus | null>(null);
  const [busy, setBusy] = useState<"small" | "medium" | "refresh" | null>(null);
  const [hint, setHint] = useState("");

  const loadStatus = useCallback(async () => {
    const next = await getSirajWidgetStatus();
    if (next) setStatus(next);
  }, []);

  useEffect(() => {
    if (!isSirajWidgetAvailable()) return;
    setAvailable(true);
    void loadStatus();
  }, [loadStatus]);

  if (!available) return null;

  const handlePin = async (size: "small" | "medium") => {
    setBusy(size);
    setHint("");
    try {
      await syncSirajWidgetNow();
      const res = await requestPinSirajWidget(size);
      if (!res.requested) {
        setHint(
          t(
            "لإضافتها يدويًا: اضغط مطوّلًا على الشاشة الرئيسية ← الأدوات (Widgets) ← سراج.",
            "To add manually: long-press the home screen → Widgets → Siraj.",
          ),
        );
      } else {
        setTimeout(() => void loadStatus(), 1500);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleRefresh = async () => {
    setBusy("refresh");
    setHint("");
    try {
      const ok = await syncSirajWidgetNow();
      await loadStatus();
      setHint(
        ok
          ? t("تم تحديث حالة السراج على الشاشة الرئيسية.", "Widget updated on your home screen.")
          : t("تعذّر التحديث الآن — تأكّد من اتصال الإنترنت.", "Could not refresh — check your connection."),
      );
    } finally {
      setBusy(null);
    }
  };

  const installed = (status?.totalCount ?? 0) > 0;

  return (
    <div className="mt-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 dark:border-emerald-900/70 dark:bg-emerald-950/30">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
            {installed ? <Sparkles size={16} /> : <LayoutGrid size={16} />}
          </div>
          <div className="min-w-0">
            <p className="text-[13.5px] font-bold leading-snug text-gray-900 dark:text-white">
              {installed
                ? t("ويدجت سراج مفعّل على شاشتك الرئيسية", "Siraj widget is active on your home screen")
                : t("ثبّت نافذة سراج على شاشتك الرئيسية", "Pin the Siraj lantern widget to your home screen")}
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-gray-600 dark:text-gray-300">
              {t(
                "يتغيّر نور السراج ولونه تلقائيًا حسب إنجازك اليومي والوقت.",
                "The lantern glow shifts automatically with your daily progress and time.",
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handlePin("small")}
            className="rounded-xl border border-emerald-600/30 bg-white px-3 py-1.5 text-[12px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-700/60 dark:bg-gray-900 dark:text-emerald-300 dark:hover:bg-emerald-950/60 cursor-pointer"
          >
            {busy === "small" ? "..." : t("المصغّر 2×2", "Small 2×2")}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handlePin("medium")}
            className="rounded-xl bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
          >
            {busy === "medium" ? "..." : t("المتوسط 4×2", "Medium 4×2")}
          </button>
          {installed && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRefresh()}
              aria-label={t("تحديث الويدجت الآن", "Refresh widget now")}
              className="inline-flex items-center gap-1 rounded-xl border border-gray-300/80 bg-white/80 px-2.5 py-1.5 text-[12px] font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900/70 dark:text-gray-200 dark:hover:bg-gray-800 cursor-pointer"
            >
              <RefreshCw size={13} className={busy === "refresh" ? "animate-spin" : ""} />
              {t("تحديث", "Sync")}
            </button>
          )}
        </div>
      </div>

      {hint && (
        <p className="mt-2.5 text-[12px] leading-relaxed text-emerald-900 dark:text-emerald-200">
          {hint}
        </p>
      )}
    </div>
  );
}