"use client";

import { useLang } from "@/lib/lang-context";
import { useAuth } from "@/lib/auth-context";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { RadialBorderInput } from "@/components/ui/input";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";

export default function LoginPage() {
  const { t } = useLang();
  const { login } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [dismissedUrlError, setDismissedUrlError] = useState(false);

  const rawCallback = searchParams.get("callbackUrl") ?? "";
  const safeCallback =
    rawCallback.startsWith("/") && !rawCallback.startsWith("//")
      ? rawCallback
      : "/dashboard";

  const urlErrorCode = dismissedUrlError ? null : searchParams.get("error");
  const oauthErrorMessage = urlErrorCode
    ? urlErrorCode === "AccessDenied"
      ? t("تعذر تسجيل الدخول بهذا الحساب أو أن الحساب معطّل.", "Access denied or this account is disabled.")
      : urlErrorCode === "Configuration"
        ? t("تسجيل الدخول بحساب جوجل غير مفعّل حاليًا.", "Google sign-in is not configured yet.")
        : t("تعذر إتمام تسجيل الدخول بحساب جوجل، يرجى المحاولة مجددًا.", "Could not complete Google sign-in. Please try again.")
    : "";
  const displayError = error || oauthErrorMessage;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError(t("يرجى ملء جميع الحقول", "Please fill in all fields"));
      return;
    }
    const success = await login(email, password, rememberMe);
    if (success) {

      router.refresh();
      window.location.assign(safeCallback);
    } else {
      setError(t("بيانات الدخول غير صحيحة أو لم يتم تأكيد البريد الإلكتروني", "Invalid credentials or email not verified"));
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center py-12 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-1.5 sm:gap-2 mb-4">
            <Image
              src="/siraj-logo.png"
              alt={t("سراج", "SIRAJ")}
              width={1254}
              height={1254}
              className="h-12 sm:h-14 w-auto object-contain shrink-0"
            />
            <Image
              src="/siraj-wordmark.png"
              alt=""
              width={2048}
              height={2048}
              className="h-16 sm:h-[4.5rem] aspect-[1284/742] w-auto object-cover object-center shrink-0"
            />
            <Image
              src="/siraj-logo.png"
              alt=""
              width={1254}
              height={1254}
              className="h-12 sm:h-14 w-auto object-contain shrink-0"
            />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t("تسجيل الدخول", "Sign In")}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {t("أدخل بياناتك للوصول إلى حسابك", "Enter your credentials to access your account")}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            {displayError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-sm rounded-xl border border-red-100 dark:border-red-900/30">
                {displayError}
              </div>
            )}
            <RadialBorderInput
              dir="rtl"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(""); setDismissedUrlError(true);
              }}
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:border-emerald-500 transition-colors"
              placeholder={t("البريد الإلكتروني", "Email")}
            />
            <RadialBorderInput
              dir="rtl"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(""); setDismissedUrlError(true);
              }}
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:border-emerald-500 transition-colors"
              placeholder="••••••••"
            />
            <div className="relative">
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <div className="flex items-center justify-between text-sm">
              <label className="flex items-center gap-2 text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-gray-300 dark:border-gray-600 accent-emerald-600 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                {t("تذكرني", "Remember me")}
              </label>
              <Link href="/auth/forgot-password" className="text-emerald-600 dark:text-emerald-400 hover:underline">
                {t("نسيت كلمة المرور؟", "Forgot password?")}
              </Link>
            </div>
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-colors shadow-lg shadow-emerald-500/20"
            >
              <LogIn size={16} />{t("تسجيل الدخول", "Sign In")}
            </button>
          </form>
          <GoogleSignInButton callbackUrl={safeCallback} mode="login" />
        </div>

        <p className="text-center text-sm text-gray-500 dark:text-gray-400 mt-6">
          {t("ليس لديك حساب؟", "Don't have an account?")}{" "}{" "}
          <Link href="/auth/register" className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline">
            {t("سجل الآن", "Register now")}
          </Link>
        </p>
      </div>
    </div>
  );
}