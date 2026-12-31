"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import {
  SirajUpdate,
  hasNativeUpdaterPlugin,
  isAndroidNativeApp,
  type AppVersionPayload,
} from "@/lib/siraj-update";

type UpdaterPhase =
  | "idle"
  | "available"
  | "downloading"
  | "verifying"
  | "external_handoff"
  | "needs_permission"
  | "ready_to_install"
  | "installing"
  | "error";

const LEGACY_MAX_VERSION_CODE = 8; // v1.7 before native SirajUpdatePlugin
const CHECK_THROTTLE_MS = 15 * 60 * 1000;
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const DISMISS_KEY_PREFIX = "siraj_update_dismissed_v";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "";
  if (bps < 1024 * 1024) {
    return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
  }
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatEta(seconds: number | null, lang: "ar" | "en"): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) {
    const s = Math.max(1, Math.round(seconds));
    return lang === "ar" ? `متبقي ~${s} ث` : `~${s}s left`;
  }
  const m = Math.ceil(seconds / 60);
  return lang === "ar" ? `متبقي ~${m} د` : `~${m}m left`;
}

function resolveApkUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl, window.location.origin).toString();
  } catch {
    return rawUrl;
  }
}

function resolveExternalApkUrl(rawUrl: string): string {
  const direct = resolveApkUrl(rawUrl);
  try {
    const u = new URL(direct);
    // Legacy v1.7 WebView keeps www.syraj.me inside the WebView (no DownloadListener).
    // Switching to the bare apex host makes Capacitor's BridgeWebViewClient open Chrome,
    // which follows the 308 redirect to www.syraj.me and downloads the APK normally.
    if (u.hostname === window.location.hostname) {
      if (u.hostname === "www.syraj.me") {
        u.hostname = "syraj.me";
      } else if (u.hostname === "syraj.me") {
        u.hostname = "www.syraj.me";
      } else if (u.hostname.endsWith(".vercel.app")) {
        u.protocol = "https:";
        u.hostname = "syraj.me";
      }
    }
    return u.toString();
  } catch {
    return direct;
  }
}

function isDismissedRecently(versionCode: number): boolean {
  try {
    const raw = window.localStorage.getItem(`${DISMISS_KEY_PREFIX}${versionCode}`);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markDismissed(versionCode: number): void {
  try {
    window.localStorage.setItem(`${DISMISS_KEY_PREFIX}${versionCode}`, String(Date.now()));
  } catch {}
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function SirajAppUpdater() {
  const { lang, t } = useLang();
  const [phase, setPhase] = useState<UpdaterPhase>("idle");
  const [release, setRelease] = useState<AppVersionPayload | null>(null);
  const [installedName, setInstalledName] = useState<string>("");
  const [isForced, setIsForced] = useState(false);
  const [nativeSupported, setNativeSupported] = useState(false);
  const [percent, setPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const lastCheckRef = useRef<number>(0);
  const phaseRef = useRef<UpdaterPhase>("idle");
  const checkingRef = useRef(false);
  const releaseSizeRef = useRef<number>(0);
  const speedTrackerRef = useRef({ lastBytes: 0, lastTs: 0, smoothBps: 0 });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    releaseSizeRef.current = Number(release?.sizeBytes || 0);
  }, [release]);

  const checkForUpdate = useCallback(async (forceCheck = false) => {
    if (!isAndroidNativeApp()) return;
    if (checkingRef.current) return;
    if (
      !forceCheck &&
      (phaseRef.current === "downloading" ||
        phaseRef.current === "verifying" ||
        phaseRef.current === "needs_permission" ||
        phaseRef.current === "installing")
    ) {
      return;
    }
    const now = Date.now();
    if (!forceCheck && now - lastCheckRef.current < CHECK_THROTTLE_MS) return;

    checkingRef.current = true;
    lastCheckRef.current = now;

    try {
      const resp = await fetch(`/api/app-version?t=${now}`, { cache: "no-store" });
      if (!resp.ok) return;
      const remote = (await resp.json()) as AppVersionPayload;
      if (!remote || !Number.isFinite(Number(remote.versionCode)) || !remote.apkUrl) return;

      const remoteCode = Number(remote.versionCode);
      const hasNative = hasNativeUpdaterPlugin();
      setNativeSupported(hasNative);

      if (hasNative) {
        const local = await SirajUpdate.getAppInfo();
        setInstalledName(local.versionName || "");
        const forced = Boolean(
          remote.forceUpdate ||
            (remote.minSupportedVersionCode && local.versionCode < remote.minSupportedVersionCode),
        );
        setIsForced(forced);

        if (remoteCode <= local.versionCode) {
          if (local.hasDownloadedApk) {
            await SirajUpdate.clearDownloadedUpdate().catch(() => {});
          }
          if (phaseRef.current !== "idle") setPhase("idle");
          return;
        }

        setRelease(remote);
        setTotalBytes(Number(remote.sizeBytes || 0));

        if (local.hasDownloadedApk && local.downloadedVersionCode >= remoteCode) {
          setPercent(100);
          setPhase(local.canRequestPackageInstalls ? "ready_to_install" : "needs_permission");
          return;
        }

        if (!forceCheck && !forced && isDismissedRecently(remoteCode)) {
          return;
        }
        setPhase("available");
      } else {
        const forced = Boolean(remote.forceUpdate);
        setIsForced(forced);
        if (remoteCode <= LEGACY_MAX_VERSION_CODE) return;
        if (!forceCheck && !forced && isDismissedRecently(remoteCode)) return;
        setInstalledName("1.7");
        setRelease(remote);
        setTotalBytes(Number(remote.sizeBytes || 0));
        setPhase("available");
      }
    } catch {
      // Fail silently on transient offline states
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isAndroidNativeApp()) return;

    const timer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, 1800);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdate(false);
      }
    };
    const onManualCheck = () => {
      void checkForUpdate(true);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("siraj:check-app-update", onManualCheck);

    let progressHandle: PluginListenerHandle | null = null;
    let permHandle: PluginListenerHandle | null = null;
    let active = true;

    if (hasNativeUpdaterPlugin()) {
      void SirajUpdate.addListener("downloadProgress", (ev) => {
        if (!active) return;

        const downloaded = Number(ev.downloadedBytes || 0);
        const total = Number(ev.totalBytes || 0) || releaseSizeRef.current;
        if (total > 0) setTotalBytes(total);
        setDownloadedBytes(downloaded);

        const computedPct =
          ev.percent >= 0
            ? ev.percent
            : total > 0
              ? Math.min(99, Math.floor((downloaded * 100) / total))
              : 0;
        setPercent(computedPct);

        if (ev.stage === "verifying") {
          setPhase("verifying");
          setEtaSeconds(null);
          return;
        }

        const now = Date.now();
        const tracker = speedTrackerRef.current;
        if (tracker.lastTs > 0 && now - tracker.lastTs >= 180 && downloaded >= tracker.lastBytes) {
          const dt = (now - tracker.lastTs) / 1000;
          const instantBps = (downloaded - tracker.lastBytes) / dt;
          tracker.smoothBps =
            tracker.smoothBps > 0 ? tracker.smoothBps * 0.65 + instantBps * 0.35 : instantBps;
          tracker.lastBytes = downloaded;
          tracker.lastTs = now;
          setSpeedBps(tracker.smoothBps);
          if (total > downloaded && tracker.smoothBps > 0) {
            setEtaSeconds((total - downloaded) / tracker.smoothBps);
          }
        } else if (tracker.lastTs === 0) {
          tracker.lastBytes = downloaded;
          tracker.lastTs = now;
        }
      }).then((h) => {
        if (active) progressHandle = h;
        else void h.remove();
      });

      void SirajUpdate.addListener("installPermissionResult", (ev) => {
        if (!active) return;
        if (ev.granted && ev.hasDownloadedApk) {
          setPhase("ready_to_install");
          void SirajUpdate.installPendingApk()
            .then((res) => {
              if (!active) return;
              if (res.status === "installing") setPhase("installing");
            })
            .catch(() => {
              if (!active) return;
              setErrorMsg(
                t("تعذر فتح مثبّت التحديث، أعد المحاولة.", "Could not launch the installer. Please try again."),
              );
              setPhase("error");
            });
        } else if (!ev.granted && ev.hasDownloadedApk) {
          setPhase("needs_permission");
        }
      }).then((h) => {
        if (active) permHandle = h;
        else void h.remove();
      });
    }

    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("siraj:check-app-update", onManualCheck);
      if (progressHandle) void progressHandle.remove();
      if (permHandle) void permHandle.remove();
    };
  }, [checkForUpdate, t]);

  const handleStartUpdate = async () => {
    if (!release) return;
    const apkUrl = resolveApkUrl(release.apkUrl);

    if (!nativeSupported) {
      // Legacy v1.7 Android WebView ignores <a download> silently:
      // attempt opening in the system browser AND show explicit manual + copy-link controls.
      setCopied(false);
      setPhase("external_handoff");
      try {
        window.open(resolveExternalApkUrl(release.apkUrl), "_blank", "noopener,noreferrer");
      } catch {}
      return;
    }

    setErrorMsg("");
    setPercent(0);
    setDownloadedBytes(0);
    setTotalBytes(Number(release.sizeBytes || 0));
    setSpeedBps(0);
    setEtaSeconds(null);
    speedTrackerRef.current = { lastBytes: 0, lastTs: 0, smoothBps: 0 };
    setPhase("downloading");

    try {
      const result = await SirajUpdate.downloadAndInstall({
        url: apkUrl,
        versionCode: release.versionCode,
        versionName: release.versionName,
        sha256: release.sha256 || "",
        sizeBytes: Number(release.sizeBytes || 0),
      });

      if (result.status === "cancelled") {
        setPhase("available");
      } else if (result.status === "needs_permission") {
        setPercent(100);
        setPhase("needs_permission");
      } else if (result.status === "installing") {
        setPercent(100);
        setPhase("installing");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setErrorMsg(
        message
          ? t(`فشل تحميل التحديث (${message}).`, `Update download failed (${message}).`)
          : t("تعذر تحميل التحديث. تحقق من اتصالك وأعد المحاولة.", "Could not download the update. Check your connection and try again."),
      );
      setPhase("error");
    }
  };

  const handleCopyLink = async () => {
    if (!release) return;
    const ok = await copyTextSafe(resolveApkUrl(release.apkUrl));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleInstallNow = async () => {
    setErrorMsg("");
    try {
      const res = await SirajUpdate.installPendingApk();
      if (res.status === "needs_permission") {
        setPhase("needs_permission");
      } else {
        setPhase("installing");
      }
    } catch {
      setErrorMsg(t("تعذر فتح مثبّت أندرويد، حاول التحميل مجددًا.", "Could not open the Android installer. Try downloading again."));
      setPhase("error");
    }
  };

  const handleOpenSettings = async () => {
    try {
      const res = await SirajUpdate.openInstallPermissionSettings();
      if (res.granted) {
        await handleInstallNow();
      }
    } catch {
      setErrorMsg(t("تعذر فتح الإعدادات تلقائيًا. فعّل التثبيت من هذا المصدر من إعدادات التطبيق.", "Could not open Settings automatically. Enable install from this source in app settings."));
      setPhase("error");
    }
  };

  const handleCancelDownload = async () => {
    try {
      await SirajUpdate.cancelDownload();
    } catch {}
    setPhase("available");
  };

  const handleDismiss = () => {
    if (release) markDismissed(release.versionCode);
    setPhase("idle");
  };

  if (phase === "idle" || !release) return null;

  const changelog =
    lang === "ar"
      ? release.changelogAr && release.changelogAr.length > 0
        ? release.changelogAr
        : release.changelogEn ?? []
      : release.changelogEn && release.changelogEn.length > 0
        ? release.changelogEn
        : release.changelogAr ?? [];

  const apkUrl = resolveApkUrl(release.apkUrl);
  const externalApkUrl = resolveExternalApkUrl(release.apkUrl);
  const effectiveTotal = totalBytes || Number(release.sizeBytes || 0);
  const sizeLabel = formatBytes(effectiveTotal);
  const downloadedLabel = formatBytes(downloadedBytes);
  const speedLabel = formatSpeed(speedBps);
  const etaLabel = formatEta(etaSeconds, lang);
  const showProgress = phase === "downloading" || phase === "verifying";
  const barWidth = phase === "verifying" ? 100 : Math.max(percent > 0 ? percent : 5, 0);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="siraj-update-title"
    >
      <style>{`
        @keyframes sirajUpdateShimmer {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
        .siraj-update-shimmer {
          animation: sirajUpdateShimmer 1.35s ease-in-out infinite;
        }
      `}</style>
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-emerald-500/30 bg-white shadow-2xl dark:border-emerald-500/25 dark:bg-[#071f19]">
        <div className="relative bg-gradient-to-br from-emerald-700 via-emerald-800 to-[#022c22] px-6 pb-5 pt-6 text-white">
          {!isForced && !showProgress && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={t("إغلاق", "Close")}
              className="absolute end-4 top-4 rounded-full p-1.5 text-emerald-100/80 transition-colors hover:bg-white/15 hover:text-white"
            >
              <X size={18} />
            </button>
          )}
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-300/30 bg-white/10 px-3 py-1 text-xs font-semibold text-emerald-100">
            <Sparkles size={13} />
            <span>{t("تحديث التطبيق", "App Update")}</span>
            <span dir="ltr" className="rounded bg-emerald-400/25 px-1.5 py-0.5 text-[11px] font-bold text-white">
              v{release.versionName}
            </span>
          </div>
          <h2 id="siraj-update-title" className="text-xl font-bold leading-snug">
            {phase === "downloading"
              ? t("جارٍ تحميل التحديث...", "Downloading update...")
              : phase === "verifying"
                ? t("جارٍ التحقق من سلامة الحزمة...", "Verifying package integrity...")
                : phase === "external_handoff"
                  ? t("أكمل التحميل عبر المتصفح", "Finish download in browser")
                  : phase === "needs_permission"
                    ? t("خطوة أخيرة لإكمال التثبيت", "One step left to install")
                    : phase === "ready_to_install"
                      ? t("التحديث جاهز للتثبيت", "Update ready to install")
                      : phase === "installing"
                        ? t("تم فتح مثبّت التحديث", "Installer opened")
                        : phase === "error"
                          ? t("تعذر إتمام التحديث", "Could not finish update")
                          : t("إصدار جديد متاح من سراج", "A new version of SIRAJ is available")}
          </h2>
          <p className="mt-1 text-sm text-emerald-100/85">
            {installedName ? (
              <span dir="ltr" className="font-medium">
                v{installedName} -&gt; v{release.versionName}
              </span>
            ) : (
              <span dir="ltr" className="font-medium">
                v{release.versionName}
              </span>
            )}
            {sizeLabel ? ` - ${sizeLabel}` : ""}
          </p>
        </div>

        <div className="space-y-4 p-6 text-gray-800 dark:text-gray-100">
          {phase === "available" && (
            <>
              {!nativeSupported && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {t(
                    "هذه النسخة القديمة لا تحتوي على محرّك التحميل الداخلي بعد. ثبّت هذا الإصدار التأسيسي مرة واحدة، وبعده ستُحمّل جميع التحديثات القادمة داخل التطبيق بشريط نسبة مباشر.",
                    "This older build lacks the native updater yet. Install this upgrade once, and all future updates will download inside the app with a live progress bar.",
                  )}
                </div>
              )}

              {changelog.length > 0 && (
                <div className="rounded-2xl bg-gray-50 p-4 dark:bg-white/5">
                  <p className="mb-2 text-xs font-semibold text-gray-500 dark:text-emerald-200/75">
                    {t("الجديد في هذا الإصدار", "What's new")}
                  </p>
                  <ul className="space-y-1.5 text-sm leading-relaxed text-gray-700 dark:text-gray-200">
                    {changelog.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 size={15} className="mt-1 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-1">
                {nativeSupported ? (
                  <button
                    type="button"
                    onClick={() => void handleStartUpdate()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-700/25 transition-colors hover:bg-emerald-800 active:scale-[0.99]"
                  >
                    <Download size={17} />
                    <span>{t("تحديث الآن داخل التطبيق", "Update now inside the app")}</span>
                  </button>
                ) : (
                  <a
                    href={externalApkUrl}
                    rel="noopener noreferrer"
                    onClick={() => {
                      setCopied(false);
                      window.setTimeout(() => setPhase("external_handoff"), 250);
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-700/25 transition-colors hover:bg-emerald-800 active:scale-[0.99]"
                  >
                    <ExternalLink size={17} />
                    <span>{t("فتح التحميل في المتصفح", "Open download in browser")}</span>
                  </a>
                )}
                {!isForced && (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                  >
                    {t("لاحقًا", "Later")}
                  </button>
                )}
              </div>
            </>
          )}

          {showProgress && (
            <div className="space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gray-500 dark:text-emerald-200/70">
                    {phase === "verifying"
                      ? t("جارٍ فحص التوقيع والملف (SHA-256)...", "Checking APK integrity (SHA-256)...")
                      : downloadedBytes > 0
                        ? t("جارٍ تنزيل حزمة التحديث...", "Downloading update package...")
                        : t("جارٍ الاتصال بالخادم...", "Connecting to server...")}
                  </p>
                  <p dir="ltr" className="mt-0.5 truncate text-xs font-medium text-gray-600 tabular-nums dark:text-gray-300">
                    {downloadedLabel && sizeLabel
                      ? `${downloadedLabel} / ${sizeLabel}`
                      : downloadedLabel || sizeLabel || "..."}
                  </p>
                </div>
                <span
                  dir="ltr"
                  className="rounded-xl bg-emerald-50 px-3 py-1 text-2xl font-extrabold leading-none text-emerald-700 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  {phase === "verifying" ? "100%" : `${percent}%`}
                </span>
              </div>

              <div
                className="relative h-4 w-full overflow-hidden rounded-full bg-gray-200/90 p-0.5 shadow-inner dark:bg-white/10"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={phase === "verifying" ? 100 : percent}
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-gradient-to-l from-emerald-400 via-emerald-600 to-emerald-700 transition-[width] duration-200 ease-out"
                  style={{ width: `${barWidth}%` }}
                >
                  <div className="siraj-update-shimmer pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400">
                <span dir="ltr" className="tabular-nums">
                  {speedLabel || t("قياس السرعة...", "Measuring...")}
                </span>
                <span>{phase === "verifying" ? t("اكتمل التنزيل", "Download complete") : etaLabel || t("لحظات قليلة", "A moment")}</span>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-2xl bg-gray-50 p-2.5 text-center text-[11px] font-semibold dark:bg-white/5">
                <div className="rounded-lg bg-emerald-100/80 py-1.5 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                  {t("1. التحميل", "1. Download")}
                </div>
                <div
                  className={`rounded-lg py-1.5 transition-colors ${
                    phase === "verifying"
                      ? "bg-emerald-100/80 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                      : "text-gray-400 dark:text-gray-500"
                  }`}
                >
                  {t("2. التحقق", "2. Verify")}
                </div>
                <div className="rounded-lg py-1.5 text-gray-400 dark:text-gray-500">
                  {t("3. التثبيت", "3. Install")}
                </div>
              </div>

              {!isForced && phase === "downloading" && (
                <button
                  type="button"
                  onClick={() => void handleCancelDownload()}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  {t("إلغاء التحميل", "Cancel download")}
                </button>
              )}
            </div>
          )}

          {phase === "external_handoff" && (
            <div className="space-y-3.5">
              <div className="rounded-2xl bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100">
                {t(
                  "إن لم يفتح المتصفح تلقائيًا، اضغط على زر «نسخ الرابط» والصقه في متصفح Chrome لتحميل التحديث وتثبيته مرة واحدة فقط فوق التطبيق الحالي.",
                  "If the browser did not open automatically, copy the link below and paste it into Chrome to install this upgrade once over the current app.",
                )}
              </div>
              <a
                href={externalApkUrl}
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <ExternalLink size={16} />
                <span>{t("فتح رابط التحميل", "Open download link")}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                <span>
                  {copied
                    ? t("تم نسخ الرابط بنجاح", "Link copied")
                    : t("نسخ رابط التحميل المباشر", "Copy direct APK link")}
                </span>
              </button>
              {!isForced && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
                >
                  {t("إغلاق", "Close")}
                </button>
              )}
            </div>
          )}

          {phase === "needs_permission" && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100">
                <ShieldCheck size={20} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                <p>
                  {t(
                    "اكتمل تحميل التحديث بنجاح داخل التطبيق. فعّل خيار «السماح من هذا المصدر» مرةً واحدة فقط، ثم ارجع ليبدأ التثبيت تلقائيًا.",
                    "Download complete! Enable \"Allow from this source\" once, then return to start installation automatically.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleOpenSettings()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <ShieldCheck size={17} />
                <span>{t("فتح الإعدادات ومنح الإذن", "Open Settings & allow")}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleInstallNow()}
                className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5"
              >
                {t("تثبيت التحديث الآن", "Install update now")}
              </button>
            </div>
          )}

          {phase === "ready_to_install" && (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-200">
                {t(
                  "ملف التحديث محفوظ وجاهز للتثبيت الآن دون إعادة تحميل.",
                  "The update package is downloaded and ready to install.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void handleInstallNow()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <CheckCircle2 size={17} />
                <span>{t("تثبيت التحديث الآن", "Install update now")}</span>
              </button>
            </div>
          )}

          {phase === "installing" && (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-200">
                {t(
                  "اضغط «تحديث» في نافذة أندرويد الظاهرة الآن لإكمال التثبيت.",
                  "Tap \"Update\" in the Android dialog shown above to finish installing.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void handleInstallNow()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <RefreshCw size={16} />
                <span>{t("إعادة فتح المثبّت", "Reopen installer")}</span>
              </button>
              {!isForced && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
                >
                  {t("إغلاق", "Close")}
                </button>
              )}
            </div>
          )}

          {phase === "error" && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleStartUpdate()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <RefreshCw size={16} />
                <span>{t("إعادة المحاولة", "Try again")}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 dark:border-gray-700 dark:text-gray-200"
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? t("تم نسخ الرابط", "Link copied") : t("نسخ رابط التحميل", "Copy APK link")}</span>
              </button>
              {!isForced && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
                >
                  {t("إغلاق", "Close")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
