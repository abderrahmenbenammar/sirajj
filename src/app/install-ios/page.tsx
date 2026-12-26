"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Compass,
  Copy,
  Download,
  Home,
  Info,
  PlusSquare,
  Share2,
  Smartphone,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";

type StandaloneNavigator = Navigator & { readonly standalone?: boolean };

const SITE_URL = "https://www.syraj.me";
const APK_URL = "/downloads/siraj.apk";

const emptySubscribe = () => () => {};

function getIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)")?.matches) return true;
  if (window.matchMedia?.("(display-mode: minimal-ui)")?.matches) return true;
  return (window.navigator as StandaloneNavigator).standalone === true;
}

function getIsIos(): boolean {
  if (typeof window === "undefined") return false;
  const { userAgent, platform, maxTouchPoints } = window.navigator;
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (platform === "MacIntel" && maxTouchPoints > 1)
  );
}

function getIsNonSafariOnIos(): boolean {
  if (!getIsIos()) return false;
  const ua = window.navigator.userAgent;
  const isKnownOther =
    /CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|WhatsApp|Telegram|Snapchat|Line/i.test(ua);
  return isKnownOther || !/Safari/.test(ua);
}

export default function InstallIosPage(): React.JSX.Element {
  const { lang, t } = useLang();
  const [copied, setCopied] = useState(false);

  const isStandalone = useSyncExternalStore(emptySubscribe, getIsStandalone, () => false);
  const isNonSafariOnIos = useSyncExternalStore(emptySubscribe, getIsNonSafariOnIos, () => false);
  const isIos = useSyncExternalStore(emptySubscribe, getIsIos, () => false);

  const handleCopyUrl = async (): Promise<void> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(SITE_URL);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      setCopied(false);
    }
  };

  const steps = [
    {
      number: "1",
      icon: Compass,
      title: t("افتح الموقع في متصفح Safari", "Open the site in Safari"),
      desc: t(
        "إذا وصلت إلى هنا من داخل واتساب أو تيليجرام أو متصفح Chrome، انسخ رابط المنصة أدناه وافتحه مباشرةً في متصفح Safari.",
        "If you opened this from WhatsApp, Telegram, or Chrome, copy the link below and open it directly in Safari.",
      ),
    },
    {
      number: "2",
      icon: Share2,
      title: t("اضغط على زر المشاركة (Share)", "Tap the Share button"),
      desc: t(
        "ستجد أيقونة مربّع يخرج منه سهم للأعلى أسفل شاشة iPhone (أو في الأعلى على iPad). وفي بعض الإصدارات قد تظهر داخل قائمة النقاط (•••).",
        "Look for the square icon with an upward arrow at the bottom of your iPhone (or top on iPad). In some layouts it may be inside the (•••) menu.",
      ),
    },
    {
      number: "3",
      icon: PlusSquare,
      title: t("اختر «إضافة إلى الشاشة الرئيسية»", "Choose \"Add to Home Screen\""),
      desc: t(
        "مرّر قائمة المشاركة للأسفل قليلًا حتى ترى خيار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen) ثم اضغط عليه.",
        "Scroll down the share sheet until you see \"Add to Home Screen\", then tap it.",
      ),
    },
    {
      number: "4",
      icon: Home,
      title: t("اضغط «إضافة» في الزاوية العلوية", "Tap \"Add\" in the top corner"),
      desc: t(
        "أكّد الإضافة بالضغط على «إضافة» (Add). ستظهر أيقونة سراج على شاشتك الرئيسية وتفتح كتطبيق مستقل دون أشرطة المتصفح.",
        "Confirm by tapping \"Add\". The SIRAJ icon will appear on your Home Screen and open like a standalone app.",
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
      >
        {lang === "ar" ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
        <span>{t("العودة إلى الرئيسية", "Back to Home")}</span>
      </Link>

      {/* Hero Header */}
      <div className="overflow-hidden rounded-3xl border border-emerald-200/70 bg-gradient-to-br from-emerald-700 to-emerald-900 p-6 text-white shadow-lg sm:p-8 dark:border-emerald-900">
        <div className="flex items-center gap-4">
          <Image
            src="/icons/icon-192x192.png"
            alt={t("شعار سراج", "SIRAJ logo")}
            width={64}
            height={64}
            className="shrink-0 rounded-2xl bg-white/10 p-1 shadow-md"
          />
          <div>
            <h1 className="text-xl font-bold leading-snug sm:text-2xl">
              {t("تثبيت سراج على iPhone و iPad", "Install SIRAJ on iPhone & iPad")}
            </h1>
            <p className="mt-1 text-sm text-emerald-100 sm:text-base">
              {t(
                "خطوات سريعة لإضافة المنصة كتطبيق على شاشتك الرئيسية وتفعيل الإشعارات.",
                "Quick steps to add the platform to your Home Screen and enable notifications.",
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Standalone Confirmation */}
      {isStandalone && (
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check size={14} />
          </span>
          <p className="leading-6">
            {t(
              "أنت تستخدم سراج المثبّت على شاشتك الرئيسية بالفعل. يمكنك الآن تفعيل الإشعارات من صفحة الإعدادات.",
              "You are already using SIRAJ installed on your Home Screen. You can enable notifications from Settings.",
            )}
          </p>
        </div>
      )}

      {/* Non-Safari iOS Warning */}
      {isNonSafariOnIos && (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <Info size={18} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="text-sm leading-6">
              <p className="font-semibold">
                {t("يبدو أنك تتصفح من خارج Safari", "You appear to be outside Safari")}
              </p>
              <p className="mt-1">
                {t(
                  "لأفضل نتيجة وتفعيل الإشعارات دون مشاكل، انسخ الرابط بالأسفل وافتحه في متصفح Safari أولًا.",
                  "For the best experience and reliable notifications, copy the link below and open it in Safari first.",
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Copy Link Box */}
      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-gray-800 dark:bg-gray-900">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
            {t("رابط المنصة لفتحه في Safari", "Platform URL for Safari")}
          </p>
          <p dir="ltr" className="mt-0.5 truncate text-start font-mono text-sm font-semibold text-gray-900 dark:text-white">
            {SITE_URL}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyUrl()}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          <span>{copied ? t("تم النسخ", "Copied") : t("نسخ الرابط", "Copy link")}</span>
        </button>
      </div>

      {/* Why not APK */}
      <div className="mt-6 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm leading-6 text-gray-700 dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-300">
        <div className="flex items-start gap-2.5">
          <Smartphone size={18} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p>
            {t(
              "لا تدعم أجهزة iPhone و iPad تثبيت ملفات APK الخاصة بأندرويد، لذا تُوفّر Apple هذه الطريقة الرسمية لإضافة سراج كتطبيق ويب خفيف مباشرةً إلى شاشتك الرئيسية.",
              "iPhone and iPad do not support Android APK files, so Apple provides this official method to add SIRAJ as a lightweight app right on your Home Screen.",
            )}
          </p>
        </div>
      </div>

      {/* Numbered Steps */}
      <section className="mt-8">
        <h2 className="mb-4 text-lg font-bold text-gray-900 dark:text-white">
          {t("خطوات التثبيت بالتفصيل", "Step-by-step installation")}
        </h2>
        <ol className="space-y-4">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                className="flex items-start gap-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5 dark:border-gray-800 dark:bg-gray-900"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-base font-bold text-white shadow-sm">
                  {step.number}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Icon size={18} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">
                      {step.title}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-sm leading-6 text-gray-600 dark:text-gray-300">
                    {step.desc}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Notifications Activation */}
      <section className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900/70 dark:bg-emerald-950/30">
        <div className="flex items-start gap-3">
          <Bell size={20} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <div>
            <h2 className="text-base font-bold text-emerald-950 dark:text-emerald-200">
              {t("تفعيل الإشعارات بعد التثبيت", "Enable notifications after installing")}
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-emerald-900/90 dark:text-emerald-200/90">
              {t(
                "افتح سراج من الأيقونة الجديدة على شاشتك الرئيسية (وليس من المتصفح)، ثم سجّل الدخول وانتقل إلى الإعدادات لتفعيل إشعارات الجهاز. يتطلب ذلك نظام iOS 16.4 أو أحدث.",
                "Open SIRAJ from the new icon on your Home Screen (not from Safari), sign in, then go to Settings to enable device notifications. Requires iOS 16.4 or newer.",
              )}
            </p>
            <Link
              href="/dashboard/settings"
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
            >
              <Bell size={15} />
              <span>{t("الانتقال إلى إعدادات الإشعارات", "Go to notification settings")}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Troubleshooting */}
      <section className="mt-8 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-bold text-gray-900 dark:text-white">
          {t("لم يظهر لك خيار الإضافة؟", "Don't see the Add option?")}
        </h2>
        <ul className="mt-3 space-y-2.5 text-sm leading-6 text-gray-600 dark:text-gray-300">
          <li>
            •{" "}
            {t(
              "تأكد أنك تستخدم متصفح Safari مباشرةً وليس نافذة داخل تطبيق تواصل اجتماعي.",
              "Make sure you are using Safari directly rather than an in-app browser.",
            )}
          </li>
          <li>
            •{" "}
            {t(
              "في قائمة المشاركة، مرّر للأسفل فقد يكون خيار «إضافة إلى الشاشة الرئيسية» أسفل القائمة؛ أو اضغط «تعديل الإجراءات» لإظهاره.",
              "Scroll down in the Share menu; \"Add to Home Screen\" may be further down, or tap \"Edit Actions\" to show it.",
            )}
          </li>
          <li>
            •{" "}
            {t(
              "إذا بقيت الإشعارات غير متاحة، تأكد من تحديث جهازك إلى iOS 16.4 أو أحدث ومنح إذن الإشعارات من إعدادات الهاتف لتطبيق سراج.",
              "If alerts are unavailable, verify your device runs iOS 16.4 or newer and allow notifications for SIRAJ in iPhone Settings.",
            )}
          </li>
        </ul>
      </section>

      {/* Android Alternative */}
      {!isIos && (
        <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-gray-800 dark:bg-gray-900/60">
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {t("هل تستخدم هاتف أندرويد بدلًا من iPhone؟", "Using an Android phone instead of iPhone?")}
          </p>
          <a
            href={APK_URL}
            download="siraj.apk"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            <Download size={16} />
            <span>{t("تحميل تطبيق أندرويد (APK)", "Download Android App (APK)")}</span>
          </a>
        </div>
      )}
    </div>
  );
}