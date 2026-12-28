"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { Capacitor } from "@capacitor/core";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useLang } from "@/lib/lang-context";

type SirajBridgeWindow = Window & {
  androidBridge?: unknown;
  webkit?: { messageHandlers?: { bridge?: unknown } };
  Capacitor?: {
    isNative?: boolean;
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
  };
};

function isInsideNativeApp(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Fallback to direct bridge inspection.
  }
  if (typeof window === "undefined") return false;
  const w = window as SirajBridgeWindow;
  if (w.androidBridge) return true;
  if (w.webkit?.messageHandlers?.bridge) return true;
  if (w.Capacitor?.isNative === true) return true;
  try {
    if (typeof w.Capacitor?.isNativePlatform === "function" && w.Capacitor.isNativePlatform()) {
      return true;
    }
    if (typeof w.Capacitor?.getPlatform === "function" && w.Capacitor.getPlatform() !== "web") {
      return true;
    }
  } catch {
    // Ignore inspection errors.
  }
  return false;
}

interface GoogleSignInButtonProps {
  callbackUrl?: string;
  mode?: "login" | "register";
}

export default function GoogleSignInButton({
  callbackUrl = "/dashboard",
  mode = "login",
}: GoogleSignInButtonProps) {
  const { t } = useLang();
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Google blocks OAuth inside Android WebView (403 disallowed_useragent),
    // so keep the web OAuth button hidden inside the native APK until native
    // Credential Manager sign-in is added.
    if (isInsideNativeApp()) return;

    let cancelled = false;
    fetch("/api/auth/providers", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { google?: unknown } | null) => {
        if (!cancelled && data && Boolean(data.google)) {
          setAvailable(true);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  const safeCallback =
    callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";

  const handleGoogleSignIn = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await signIn("google", { redirectTo: safeCallback });
    } catch {
      setLoading(false);
    }
  };

  return (
    <div className="mt-5">
      <div className="relative flex items-center gap-3 mb-4">
        <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
        <span className="text-xs text-gray-400 dark:text-gray-500 select-none">
          {t("أو", "or")}
        </span>
        <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
      </div>

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading}
        className="w-full flex items-center justify-center gap-3 px-4 py-2.5 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-750 text-gray-800 dark:text-gray-100 font-medium text-sm rounded-xl border border-gray-200 dark:border-gray-700 transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? (
          <Loader2 size={18} className="animate-spin text-emerald-600 dark:text-emerald-400" />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-[18px] h-[18px] shrink-0"
          >
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.5-1.12 2.77-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.28v3.11A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.13-1.56.37-2.28V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l3.99-3.11z"
            />
            <path
              fill="#EA4335"
              d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l3.99 3.11C6.22 6.87 8.87 4.76 12 4.76z"
            />
          </svg>
        )}
        <span>{t("المتابعة بحساب جوجل", "Continue with Google")}</span>
      </button>

      {mode === "register" && (
        <p className="text-[11px] text-center text-gray-500 dark:text-gray-400 mt-3 leading-relaxed">
          {t("بالمتابعة بحساب جوجل فإنك توافق على ", "By continuing with Google, you agree to the ")}
          <Link href="/terms" className="text-emerald-600 dark:text-emerald-400 hover:underline">
            {t("الشروط والأحكام", "Terms of Service")}
          </Link>
          {t(" و ", " and ")}
          <Link href="/privacy" className="text-emerald-600 dark:text-emerald-400 hover:underline">
            {t("سياسة الخصوصية", "Privacy Policy")}
          </Link>
        </p>
      )}
    </div>
  );
}
