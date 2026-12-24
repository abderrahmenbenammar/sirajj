"use client";

import { useLang } from "@/lib/lang-context";
import { useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Mail, CheckCircle } from "lucide-react";
import Link from "next/link";
import { RadialBorderInput } from "@/components/ui/input";

export default function ForgotPasswordPage() {
  const { t, lang } = useLang();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (email) {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        setError(t("تعذر إرسال رابط إعادة التعيين حالياً، يرجى المحاولة لاحقاً", "Couldn't send a reset link right now. Please try again later."));
        return;
      }
      setSent(true);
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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {t("نسيت كلمة المرور؟", "Forgot Password?")}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
            {t(
              "أدخل بريدك الإلكتروني وسنرسل لك رابط إعادة تعيين كلمة المرور",
              "Enter your email and we'll send you a password reset link"
            )}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 p-6 sm:p-8">
          {!sent ? (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <p className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-sm">
                  {error}
                </p>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t("البريد الإلكتروني", "Email")}
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <RadialBorderInput
                    dir="rtl"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full ps-10 pe-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 outline-none focus-border-emerald-500 transition-colors"
                    placeholder="you@example.com"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-colors shadow-lg shadow-emerald-500/20"
              >
                {t("إرسال رابط إعادة التعيين", "Send Reset Link")}
                {lang === "ar" ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}
              </button>
            </form>
          ) : (
            <div className="text-center py-4">
              <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center mx-auto mb-4">
                <CheckCircle size={32} className="text-emerald-600 dark:text-emerald-400" />
              </div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                {t("تم الإرسال بنجاح", "Email Sent Successfully")}
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                {t(
                  "إذا كان البريد الإلكتروني مسجلاً لدينا، فسنرسل إليه رابط إعادة تعيين كلمة المرور. يرجى التحقق من بريدك.",
                  `If that email is registered with us, we'll send it a password reset link. Please check your inbox.`
                )}
              </p>
              <div className="mb-6 flex items-start gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 text-start text-xs leading-relaxed text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-950/20 dark:text-emerald-300">
                <Mail size={15} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {lang === "ar" ? (
                    <>
                      أُرسلت الرسالة بنجاح. إن لم تظهر في بريدك الوارد، يُرجى مراجعة مجلد{" "}
                      <span className="font-semibold">
                        الرسائل غير المرغوب فيها (<bdi dir="ltr">Spam</bdi>)
                      </span>{" "}
                      وتمييزها بـ «ليست رسالة غير مرغوب فيها».
                    </>
                  ) : (
                    <>
                      Email sent successfully. If it does not appear in your inbox, please check your{" "}
                      <span className="font-semibold">Spam</span> folder and mark it as “Not spam”.
                    </>
                  )}
                </span>
              </div>
              <button
                onClick={() => setSent(false)}
                className="text-sm text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                {t("إعادة الإرسال", "Resend")}
              </button>
            </div>
          )}
        </div>

        <p className="text-center text-sm text-gray-500 dark:text-gray-400 mt-6">
          <Link href="/auth/login" className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline inline-flex items-center gap-1">
            {lang === "ar" ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}
            {t("العودة لتسجيل الدخول", "Back to Sign In")}
          </Link>
        </p>
      </div>
    </div>
  );
}