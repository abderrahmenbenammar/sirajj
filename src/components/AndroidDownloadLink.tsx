"use client";

import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, Smartphone } from "lucide-react";
import { useLang } from "@/lib/lang-context";

const APK_URL = "/downloads/siraj.apk";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => !Capacitor.isNativePlatform();
const getServerSnapshot = () => false;

type AndroidDownloadLinkProps = {
  variant?: "footer" | "settings";
};

export default function AndroidDownloadLink({ variant = "footer" }: AndroidDownloadLinkProps) {
  const { t } = useLang();
  const visible = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  if (!visible) return null;

  if (variant === "settings") {
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <a
          href={APK_URL}
          download="siraj.apk"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <Download size={14} className="shrink-0" />
          <span>{t("تحميل تطبيق أندرويد (APK)", "Download Android App (APK)")}</span>
        </a>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <a
        href={APK_URL}
        download="siraj.apk"
        className="inline-flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3.5 py-2 text-start text-white transition-colors hover:border-emerald-400 hover:bg-emerald-900/60"
      >
        <Smartphone size={18} className="shrink-0 text-emerald-400" />
        <span className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">{t("تحميل تطبيق سراج", "Download SIRAJ App")}</span>
          <span className="text-xs text-gray-400">{t("لأجهزة أندرويد (APK)", "For Android (APK)")}</span>
        </span>
        <Download size={15} className="ms-1 shrink-0 text-emerald-400" />
      </a>
      <p className="mt-1.5 text-xs text-gray-500 leading-relaxed">
        {t(
          "بعد التحميل: اسمح بالتثبيت من هذا المصدر ثم سجّل الدخول لتصلك الإشعارات.",
          "After download: allow install from this source, then sign in for alerts."
        )}
      </p>
    </div>
  );
}
