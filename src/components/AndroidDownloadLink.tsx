"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Capacitor } from "@capacitor/core";
import { ChevronLeft, ChevronRight, Compass, Download, Smartphone } from "lucide-react";
import { useLang } from "@/lib/lang-context";

const APK_URL = "/downloads/siraj.apk";
const IOS_GUIDE_PATH = "/install-ios";
const APK_DOWNLOADED_KEY = "siraj_apk_downloaded";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => {
  try {
    return !Capacitor.isNativePlatform();
  } catch {
    return true;
  }
};
const getServerSnapshot = () => false;

type AndroidDownloadLinkProps = {
  variant?: "footer" | "settings";
};

export default function AndroidDownloadLink({ variant = "footer" }: AndroidDownloadLinkProps) {
  const { lang, t } = useLang();
  const visible = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  if (!visible) return null;

  const markApkDownloaded = () => {
    try {
      window.localStorage.setItem(APK_DOWNLOADED_KEY, "true");
    } catch {}
  };

  if (variant === "settings") {
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <a
          href={APK_URL}
          download="siraj.apk"
          onClick={markApkDownloaded}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <Download size={14} className="shrink-0" aria-hidden="true" />
          <span>{t("تحميل تطبيق أندرويد (APK)", "Download Android App (APK)")}</span>
        </a>
      </div>
    );
  }

  const DirChevron = lang === "ar" ? ChevronLeft : ChevronRight;

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <a
        href={APK_URL}
        download="siraj.apk"
        onClick={markApkDownloaded}
        className="inline-flex w-full max-w-[260px] items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3.5 py-2 text-start text-white transition-colors hover:border-emerald-400 hover:bg-emerald-900/60"
      >
        <Smartphone size={18} className="shrink-0 text-emerald-400" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-sm font-semibold">{t("تحميل تطبيق سراج", "Download SIRAJ App")}</span>
          <span className="text-xs text-gray-400">{t("لأجهزة أندرويد (APK)", "For Android (APK)")}</span>
        </span>
        <Download size={15} className="ms-1 shrink-0 text-emerald-400" aria-hidden="true" />
      </a>
      <Link
        href={IOS_GUIDE_PATH}
        className="inline-flex w-full max-w-[260px] items-center gap-2.5 rounded-xl border border-gray-700/80 bg-gray-900/70 px-3.5 py-2 text-start text-gray-100 transition-colors hover:border-emerald-500/50 hover:bg-gray-800/80"
      >
        <Compass size={18} className="shrink-0 text-emerald-400" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-sm font-semibold">{t("تثبيت على iPhone و iPad", "Install on iPhone & iPad")}</span>
          <span className="text-xs text-gray-400">{t("دليل الإضافة عبر Safari", "Safari Home Screen guide")}</span>
        </span>
        <DirChevron size={15} className="ms-1 shrink-0 text-gray-400" aria-hidden="true" />
      </Link>
      <p className="mt-0.5 text-xs text-gray-500 leading-relaxed">
        {t(
          "لأندرويد: اسمح بالتثبيت من هذا المصدر ثم سجّل الدخول لتصلك الإشعارات.",
          "Android: allow install from this source, then sign in for alerts."
        )}
      </p>
    </div>
  );
}