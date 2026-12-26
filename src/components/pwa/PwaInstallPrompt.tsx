"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { Check, Compass, Download, Smartphone, X } from "lucide-react";
import { useLang } from "@/lib/lang-context";

/** iOS Safari exposes `navigator.standalone` instead of the install event. */
type StandaloneNavigator = Navigator & { readonly standalone?: boolean };
type PromptMode = "apk" | "ios";

const APK_URL = "/downloads/siraj.apk";
const IOS_GUIDE_PATH = "/install-ios";
const APK_DOWNLOADED_KEY = "siraj_apk_downloaded";
const APK_DISMISS_KEY = "siraj_apk_prompt_dismissed";
const IOS_DISMISS_KEY = "pwa_prompt_dismissed";

const APK_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const IOS_DISMISS_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const SHOW_DELAY_MS = 3500;
const DOWNLOAD_FEEDBACK_MS = 5000;

// In-memory fallbacks in case browser storage is blocked.
let apkDownloadedInMemory = false;
let apkDismissedAtInMemory: number | null = null;
let iosDismissedAtInMemory: number | null = null;

function isInsideNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function isStandaloneMode(): boolean {
  if (window.matchMedia?.("(display-mode: standalone)")?.matches) return true;
  if (window.matchMedia?.("(display-mode: minimal-ui)")?.matches) return true;
  return (window.navigator as StandaloneNavigator).standalone === true;
}

function isIosDevice(): boolean {
  const { userAgent, platform, maxTouchPoints } = window.navigator;
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (platform === "MacIntel" && maxTouchPoints > 1)
  );
}

function hasDownloadedApk(): boolean {
  if (apkDownloadedInMemory) return true;
  try {
    return window.localStorage.getItem(APK_DOWNLOADED_KEY) === "true";
  } catch {
    return false;
  }
}

function rememberApkDownloaded(): void {
  apkDownloadedInMemory = true;
  try {
    window.localStorage.setItem(APK_DOWNLOADED_KEY, "true");
  } catch {
    // In-memory flag still hides the prompt during this session.
  }
}

function isDismissedWithin(storageKey: string, cooldownMs: number, inMemoryTs: number | null): boolean {
  try {
    const rawValue = window.localStorage.getItem(storageKey);
    if (rawValue === null || rawValue === "") {
      return inMemoryTs !== null && Date.now() - inMemoryTs < cooldownMs;
    }
    if (rawValue === "true") return true;

    const timestamp = Number(rawValue);
    if (!Number.isFinite(timestamp) || timestamp > Date.now()) {
      window.localStorage.removeItem(storageKey);
      return false;
    }
    return Date.now() - timestamp < cooldownMs;
  } catch {
    return inMemoryTs !== null && Date.now() - inMemoryTs < cooldownMs;
  }
}

function rememberDismissal(storageKey: string, isIos: boolean): void {
  const now = Date.now();
  if (isIos) iosDismissedAtInMemory = now;
  else apkDismissedAtInMemory = now;
  try {
    window.localStorage.setItem(storageKey, String(now));
  } catch {
    // In-memory timestamp still prevents repeated prompts in this session.
  }
}

export default function PwaInstallPrompt(): React.JSX.Element | null {
  const { t } = useLang();
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(false);
  const [mode, setMode] = useState<PromptMode>("apk");
  const [downloaded, setDownloaded] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (pathname === IOS_GUIDE_PATH || isInsideNativeApp()) return;

    const ios = isIosDevice();
    if (ios) {
      if (isStandaloneMode()) return;
      if (isDismissedWithin(IOS_DISMISS_KEY, IOS_DISMISS_COOLDOWN_MS, iosDismissedAtInMemory)) return;
    } else {
      if (hasDownloadedApk()) return;
      if (isDismissedWithin(APK_DISMISS_KEY, APK_DISMISS_COOLDOWN_MS, apkDismissedAtInMemory)) return;
    }

    let remaining = SHOW_DELAY_MS;
    let timer: number | null = null;
    let startedAt = 0;

    const pauseTimer = (): void => {
      if (timer === null) return;
      window.clearTimeout(timer);
      timer = null;
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
    };

    const startTimer = (): void => {
      if (timer !== null || document.visibilityState === "hidden") return;
      startedAt = Date.now();
      timer = window.setTimeout(() => {
        timer = null;
        remaining = 0;
        setMode(ios ? "ios" : "apk");
        setVisible(true);
      }, remaining);
    };

    const handleVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") pauseTimer();
      else startTimer();
    };

    startTimer();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [pathname]);

  useEffect(() => {
    if (!visible) return;
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const dismiss = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setShown(false);
    setVisible(false);
    if (!downloaded) {
      const isIos = mode === "ios";
      rememberDismissal(isIos ? IOS_DISMISS_KEY : APK_DISMISS_KEY, isIos);
    }
  }, [downloaded, mode]);

  const handleDownloadApk = useCallback((): void => {
    rememberApkDownloaded();
    setDownloaded(true);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setShown(false);
      setVisible(false);
      closeTimerRef.current = null;
    }, DOWNLOAD_FEEDBACK_MS);
  }, []);

  const handleGoToIosGuide = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setShown(false);
    setVisible(false);
    if (mode === "ios") {
      rememberDismissal(IOS_DISMISS_KEY, true);
    }
  }, [mode]);

  if (!visible || pathname === IOS_GUIDE_PATH) return null;

  const isIos = mode === "ios";

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[100] sm:inset-x-auto sm:end-6 sm:bottom-6 sm:w-full sm:max-w-md">
      <section
        aria-labelledby="pwa-install-title"
        className={`pointer-events-auto overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl transition-all duration-300 dark:border-gray-700 dark:bg-gray-900 ${
          shown ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
        }`}
      >
        <div className="flex items-center gap-3 bg-gradient-to-br from-emerald-700 to-emerald-900 px-4 py-3 text-white">
          <Image
            src="/icons/icon-192x192.png"
            alt=""
            width={40}
            height={40}
            className="shrink-0 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <h2 id="pwa-install-title" className="truncate text-sm font-bold">
              {isIos
                ? t("تطبيق سراج على iPhone", "SIRAJ on iPhone")
                : t("حمّل تطبيق سراج", "Download SIRAJ App")}
            </h2>
            <p className="truncate text-sm text-emerald-100">
              {isIos
                ? t("تثبيت مباشر عبر الشاشة الرئيسية", "Direct Home Screen setup")
                : t("لأجهزة أندرويد · إشعارات فورية", "For Android · Instant alerts")}
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label={t("إغلاق دعوة التحميل", "Dismiss download prompt")}
            className="rounded-lg p-1.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 py-4">
          {downloaded ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 p-3 text-sm leading-6 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <Check size={18} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <p>
                {t(
                  "بدأ تحميل التطبيق. بعد اكتماله افتح الملف وثبّته، ثم سجّل الدخول لتصلك الإشعارات بالصوت المخصص.",
                  "Download started. Open the file once finished to install, then sign in for custom alert sounds.",
                )}
              </p>
            </div>
          ) : isIos ? (
            <>
              <p className="flex items-start gap-2 text-sm leading-6 text-gray-600 dark:text-gray-300">
                <Smartphone size={17} className="mt-1 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  {t(
                    "أجهزة iPhone و iPad لا تدعم ملفات APK؛ افتح صفحة الشرح السريع لتثبيت سراج على شاشتك الرئيسية وتفعيل الإشعارات.",
                    "iPhone and iPad do not support APK files; open the quick guide to install SIRAJ on your Home Screen and enable alerts.",
                  )}
                </span>
              </p>
              <div className="mt-4 flex gap-2">
                <Link
                  href={IOS_GUIDE_PATH}
                  onClick={handleGoToIosGuide}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <Compass size={16} aria-hidden="true" />
                  {t("طريقة التثبيت على iPhone", "How to install on iPhone")}
                </Link>
                <button
                  type="button"
                  onClick={dismiss}
                  className="rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                >
                  {t("ليس الآن", "Not now")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="flex items-start gap-2 text-sm leading-6 text-gray-600 dark:text-gray-300">
                <Smartphone size={17} className="mt-1 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  {t(
                    "ثبّت تطبيق سراج الرسمي بحجم خفيف للوصول السريع إلى دروسك وتصلك الإشعارات بالصوت المخصص.",
                    "Install the lightweight official SIRAJ app for quick access to your lessons and custom alert sounds.",
                  )}
                </span>
              </p>
              <div className="mt-4 flex gap-2">
                <a
                  href={APK_URL}
                  download="siraj.apk"
                  onClick={handleDownloadApk}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <Download size={16} aria-hidden="true" />
                  {t("تحميل التطبيق (APK)", "Download App (APK)")}
                </a>
                <button
                  type="button"
                  onClick={dismiss}
                  className="rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                >
                  {t("ليس الآن", "Not now")}
                </button>
              </div>
              <div className="mt-3 text-center">
                <Link
                  href={IOS_GUIDE_PATH}
                  onClick={handleGoToIosGuide}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
                >
                  <Compass size={13} aria-hidden="true" />
                  <span>{t("تستخدم iPhone أو iPad؟ طريقة التثبيت", "Using iPhone or iPad? How to install")}</span>
                </Link>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}