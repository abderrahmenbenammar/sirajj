"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Capacitor } from "@capacitor/core";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";

const APK_URL = "/downloads/siraj.apk";
const IOS_GUIDE_PATH = "/install-ios";
const APK_DOWNLOADED_KEY = "siraj_apk_downloaded";

type DlPhase = "idle" | "downloading" | "done" | "error";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => {
  try {
    return !Capacitor.isNativePlatform();
  } catch {
    return true;
  }
};
const getServerSnapshot = () => false;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "";
  if (bps < 1024 * 1024) return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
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

function triggerBlobDownload(blobUrl: string, filename: string): void {
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

type AndroidDownloadLinkProps = {
  variant?: "footer" | "settings";
};

export default function AndroidDownloadLink({ variant = "footer" }: AndroidDownloadLinkProps) {
  const { lang, t } = useLang();
  const visible = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  const [phase, setPhase] = useState<DlPhase>("idle");
  const [percent, setPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const savedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    };
  }, []);

  if (!visible) return null;

  const markApkDownloaded = () => {
    try {
      window.localStorage.setItem(APK_DOWNLOADED_KEY, "true");
    } catch {}
  };

  const cleanupBlobUrl = () => {
    if (savedUrlRef.current) {
      URL.revokeObjectURL(savedUrlRef.current);
      savedUrlRef.current = null;
    }
    setSavedUrl(null);
  };

  const handleCancel = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setPhase("idle");
    setPercent(0);
    setDownloadedBytes(0);
    setSpeedBps(0);
    setEtaSeconds(null);
  };

  const handleStartDownload = async () => {
    if (phase === "downloading") return;
    cleanupBlobUrl();
    setErrorMsg("");
    setPercent(0);
    setDownloadedBytes(0);
    setTotalBytes(0);
    setSpeedBps(0);
    setEtaSeconds(null);
    setPhase("downloading");

    const controller = new AbortController();
    abortRef.current = controller;

    let knownTotal = 0;
    const metaPromise = fetch("/api/app-version", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => {
        if (m && Number(m.sizeBytes) > 0 && knownTotal === 0) {
          knownTotal = Number(m.sizeBytes);
          setTotalBytes(knownTotal);
        }
      })
      .catch(() => {});

    try {
      const response = await fetch(`${APK_URL}?t=${Date.now()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const headerLen = Number(response.headers.get("content-length") || "0");
      if (headerLen > 0) {
        knownTotal = headerLen;
        setTotalBytes(headerLen);
      } else {
        await metaPromise;
      }

      if (!response.body || typeof response.body.getReader !== "function") {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        savedUrlRef.current = url;
        setSavedUrl(url);
        setDownloadedBytes(blob.size);
        setTotalBytes(blob.size);
        setPercent(100);
        setPhase("done");
        markApkDownloaded();
        triggerBlobDownload(url, "siraj.apk");
        return;
      }

      const reader = response.body.getReader();
      const chunks: ArrayBuffer[] = [];
      let received = 0;
      let lastBytes = 0;
      let lastTs = Date.now();
      let smoothBps = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        chunks.push(value.slice().buffer);
        received += value.byteLength;

        const now = Date.now();
        if (now - lastTs >= 120 || (knownTotal > 0 && received >= knownTotal)) {
          const dt = Math.max(0.05, (now - lastTs) / 1000);
          const instantBps = (received - lastBytes) / dt;
          smoothBps = smoothBps > 0 ? smoothBps * 0.65 + instantBps * 0.35 : instantBps;
          lastBytes = received;
          lastTs = now;

          setDownloadedBytes(received);
          setSpeedBps(smoothBps);
          if (knownTotal > 0) {
            const pct = Math.min(99, Math.floor((received * 100) / knownTotal));
            setPercent(pct);
            if (received < knownTotal && smoothBps > 0) {
              setEtaSeconds((knownTotal - received) / smoothBps);
            }
          }
        }
      }

      const blob = new Blob(chunks, {
        type: "application/vnd.android.package-archive",
      });
      const blobUrl = URL.createObjectURL(blob);
      savedUrlRef.current = blobUrl;
      setSavedUrl(blobUrl);
      setDownloadedBytes(blob.size);
      setTotalBytes(blob.size);
      setPercent(100);
      setEtaSeconds(null);
      setPhase("done");
      markApkDownloaded();
      triggerBlobDownload(blobUrl, "siraj.apk");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMsg(
        t(
          "تعذر تتبّع التحميل داخل الصفحة. اضغط «تحميل مباشر» بالأسفل.",
          "Could not stream the download. Use the direct download link below.",
        ),
      );
      setPhase("error");
    } finally {
      abortRef.current = null;
    }
  };

  const isFooter = variant === "footer";
  const progressBoxClass = isFooter
    ? "w-full max-w-[260px] rounded-xl border border-emerald-500/40 bg-emerald-950/80 p-3 text-white shadow-lg"
    : "w-full max-w-sm rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-emerald-950 shadow-sm dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-100";

  const trackClass = isFooter
    ? "relative h-2.5 w-full overflow-hidden rounded-full bg-white/15"
    : "relative h-2.5 w-full overflow-hidden rounded-full bg-emerald-200/70 dark:bg-white/15";

  const mutedTextClass = isFooter
    ? "text-[11px] text-emerald-100/75"
    : "text-[11px] text-emerald-800/80 dark:text-emerald-200/75";

  const renderProgressPanel = () => {
    if (phase === "idle") return null;
    const downloadedLabel = formatBytes(downloadedBytes);
    const totalLabel = formatBytes(totalBytes);
    const speedLabel = formatSpeed(speedBps);
    const etaLabel = formatEta(etaSeconds, lang);

    return (
      <div className={progressBoxClass} role="status" aria-live="polite">
        <style>{`
          @keyframes sirajBtnShimmer {
            0% { transform: translateX(100%); }
            100% { transform: translateX(-100%); }
          }
          .siraj-btn-shimmer {
            animation: sirajBtnShimmer 1.3s ease-in-out infinite;
          }
        `}</style>

        {phase === "downloading" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                {t("جارٍ تحميل التطبيق...", "Downloading app...")}
              </span>
              <div className="flex items-center gap-1.5">
                <span dir="ltr" className="text-sm font-extrabold tabular-nums text-emerald-400">
                  {percent}%
                </span>
                <button
                  type="button"
                  onClick={handleCancel}
                  aria-label={t("إلغاء التحميل", "Cancel download")}
                  className="rounded-full p-0.5 opacity-75 transition-opacity hover:opacity-100"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div
              className={trackClass}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <div
                className="relative h-full overflow-hidden rounded-full bg-gradient-to-l from-emerald-300 via-emerald-500 to-emerald-600 transition-[width] duration-150 ease-out"
                style={{ width: `${Math.max(4, percent)}%` }}
              >
                <div className="siraj-btn-shimmer pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent" />
              </div>
            </div>
            <div className={`flex items-center justify-between tabular-nums ${mutedTextClass}`}>
              <span dir="ltr">
                {downloadedLabel && totalLabel
                  ? `${downloadedLabel} / ${totalLabel}`
                  : downloadedLabel || t("اتصال...", "Connecting...")}
              </span>
              <span>{speedLabel ? `${speedLabel}${etaLabel ? ` - ${etaLabel}` : ""}` : etaLabel}</span>
            </div>
          </div>
        )}

        {phase === "done" && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
              <span>{t("اكتمل التحميل (100%) - افتح الملف للتثبيت", "Download complete (100%) - open to install")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {savedUrl && (
                <a
                  href={savedUrl}
                  download="siraj.apk"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                >
                  <Download size={12} />
                  <span>{t("حفظ الملف مجددًا", "Save again")}</span>
                </a>
              )}
              <a
                href={APK_URL}
                download="siraj.apk"
                className={`text-[11px] underline underline-offset-2 ${mutedTextClass}`}
              >
                {t("رابط مباشر", "Direct link")}
              </a>
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="space-y-2">
            <div className="flex items-start gap-1.5 text-xs">
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleStartDownload()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
              >
                <RefreshCw size={12} />
                <span>{t("إعادة المحاولة", "Retry")}</span>
              </button>
              <a
                href={APK_URL}
                download="siraj.apk"
                onClick={markApkDownloaded}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 px-2.5 py-1 text-[11px] font-semibold hover:bg-emerald-500/15"
              >
                <Download size={12} />
                <span>{t("تحميل مباشر", "Direct download")}</span>
              </a>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (variant === "settings") {
    return (
      <div className="mt-2.5 flex flex-col items-start gap-2">
        <button
          type="button"
          onClick={() => void handleStartDownload()}
          disabled={phase === "downloading"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-75 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <Download size={14} className="shrink-0" aria-hidden="true" />
          <span>
            {phase === "downloading"
              ? t(`جارٍ التحميل ${percent}%...`, `Downloading ${percent}%...`)
              : t("تحميل تطبيق أندرويد (APK)", "Download Android App (APK)")}
          </span>
        </button>
        {renderProgressPanel()}
      </div>
    );
  }

  const DirChevron = lang === "ar" ? ChevronLeft : ChevronRight;

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={() => void handleStartDownload()}
        disabled={phase === "downloading"}
        className="inline-flex w-full max-w-[260px] items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3.5 py-2 text-start text-white transition-colors hover:border-emerald-400 hover:bg-emerald-900/60 disabled:cursor-not-allowed disabled:opacity-80"
      >
        <Smartphone size={18} className="shrink-0 text-emerald-400" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-sm font-semibold">
            {phase === "downloading"
              ? t(`جارٍ التحميل (${percent}%)`, `Downloading (${percent}%)`)
              : t("تحميل تطبيق سراج", "Download SIRAJ App")}
          </span>
          <span className="text-xs text-gray-400">{t("لأجهزة أندرويد (APK)", "For Android (APK)")}</span>
        </span>
        <Download size={15} className="ms-1 shrink-0 text-emerald-400" aria-hidden="true" />
      </button>
      {renderProgressPanel()}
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
      <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
        {t(
          "لأندرويد: اسمح بالتثبيت من هذا المصدر ثم سجّل الدخول لتصلك الإشعارات.",
          "Android: allow install from this source, then sign in for alerts.",
        )}
      </p>
    </div>
  );
}
