"use client";

import Link from "next/link";
import { useLang } from "@/lib/lang-context";
import { useTheme } from "@/lib/theme-context";
import { useAuth } from "@/lib/auth-context";
import { Capacitor, type PermissionState } from "@capacitor/core";
import AndroidDownloadLink from "@/components/AndroidDownloadLink";
import { PushNotifications } from "@capacitor/push-notifications";
import { User, Globe, Moon, Shield, LogOut, Volume2, Bell, BellRing, Send, Play, Smartphone, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import SirajLoading from "@/components/ui/SirajLoading";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import { installNotificationAudioUnlock, playNotificationSound, setNotificationSoundPreference } from "@/lib/notification-sound";
import { usePushSubscription } from "@/lib/push-subscription";
import { ensurePushPermission } from "@/lib/push-permissions";

export default function SettingsPage() {
  const { t, lang, toggleLang } = useLang();
  const { theme, toggleTheme } = useTheme();
  const { isAuthenticated, isAuthLoading, user, logout } = useAuth();
  const { dialog, notify } = useSirajMessage();

  const [name, setName] = useState("");
  const [nameLoaded, setNameLoaded] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  const push = usePushSubscription();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundLoaded, setSoundLoaded] = useState(false);
  const [soundSaving, setSoundSaving] = useState(false);
  const [soundError, setSoundError] = useState("");
  const [notifStatus, setNotifStatus] = useState<{
    vapidConfigured: boolean;
    fcmConfigured: boolean;
    webSubscriptionCount: number;
    nativeDeviceCount: number;
  } | null>(null);
  const [nativePermission, setNativePermission] = useState<PermissionState | null>(null);
  const [nativeRequesting, setNativeRequesting] = useState(false);
  const [testingSound, setTestingSound] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);

  const refreshNotifStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/status", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setNotifStatus({
        vapidConfigured: Boolean(data.vapidConfigured),
        fcmConfigured: Boolean(data.fcmConfigured),
        webSubscriptionCount: Number(data.webSubscriptionCount ?? 0),
        nativeDeviceCount: Number(data.nativeDeviceCount ?? 0),
      });
    } catch {
      // Ignore transient status fetch failure.
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cleanup = installNotificationAudioUnlock();
    fetch("/api/notifications/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setNotifStatus({
          vapidConfigured: Boolean(data.vapidConfigured),
          fcmConfigured: Boolean(data.fcmConfigured),
          webSubscriptionCount: Number(data.webSubscriptionCount ?? 0),
          nativeDeviceCount: Number(data.nativeDeviceCount ?? 0),
        });
      })
      .catch(() => {
        // Ignore transient status fetch failure.
      });
    if (Capacitor.isNativePlatform()) {
      PushNotifications.checkPermissions()
        .then((status) => {
          if (active) setNativePermission(status.receive);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
      cleanup();
    };
  }, []);

  // جلب تفضيل الصوت مباشرة من الخادم (الجلسات JWT تتقادم بعد التحديث)
  useEffect(() => {
    let active = true;
    fetch("/api/auth/update-profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { notificationSoundEnabled?: unknown } | null) => {
        if (active && typeof data?.notificationSoundEnabled === "boolean") {
          setSoundEnabled(data.notificationSoundEnabled);
          setNotificationSoundPreference(data.notificationSoundEnabled);
        }
      })
      .catch(() => {
        if (active) setSoundError(t("تعذر جلب الإعداد", "Failed to load the setting"));
      })
      .finally(() => {
        if (active) setSoundLoaded(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isAuthLoading) {
    return <SirajLoading />;
  }

  if (!isAuthenticated) {
    return (
      <div className="py-20 text-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">{t("يرجى تسجيل الدخول", "Please sign in")}</h1>
        <Link href="/auth/login" className="text-emerald-600 dark:text-emerald-400 hover:underline">{t("تسجيل الدخول", "Sign In")}</Link>
      </div>
    );
  }

  if (!nameLoaded && user?.name) {
    setName(user.name);
    setNameLoaded(true);
  }

  const handleToggleSound = async () => {
    if (!soundLoaded || soundSaving) return;
    const next = !soundEnabled;
    setSoundSaving(true);
    setSoundError("");
    try {
      const res = await fetch("/api/auth/update-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationSoundEnabled: next }),
      });
      const data: { error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "failed");
      setSoundEnabled(next);
      setNotificationSoundPreference(next);
      notify(t("تم الحفظ بنجاح", "Saved successfully"), "success");
      // معاينة فورية عند التفعيل (ضمن نقرة المستخدم — مسموح بالتشغيل)
      if (next) void playNotificationSound({ force: true });
    } catch (e) {
      setSoundError(e instanceof Error && e.message !== "failed" ? e.message : t("تعذر حفظ الإعداد", "Could not save the setting"));
      notify(t("تعذر حفظ الإعداد", "Could not save the setting"), "error");
    } finally {
      setSoundSaving(false);
    }
  };

  const handleEnableWebPush = async () => {
    setTestFeedback(null);
    const ok = await push.enable();
    await refreshNotifStatus();
    if (ok) {
      setTestFeedback({
        tone: "ok",
        text: t("تم تفعيل إشعارات هذا الجهاز وربطه بحسابك.", "Push notifications enabled on this device."),
      });
    }
  };

  const handleEnableNative = async () => {
    setNativeRequesting(true);
    setTestFeedback(null);
    try {
      const state = await ensurePushPermission();
      if (state !== null) setNativePermission(state);
      if (state === "granted") {
        await PushNotifications.register();
        setTimeout(() => void refreshNotifStatus(), 1500);
        setTestFeedback({
          tone: "ok",
          text: t("تم تفعيل إشعارات التطبيق. إن لم يصل الصوت المخصّص في الخلفية فحدّث نسخة APK.", "App notifications enabled. Rebuild APK if custom background sound is missing."),
        });
      }
    } catch {
      setTestFeedback({
        tone: "error",
        text: t("تعذر تفعيل إشعارات التطبيق.", "Failed to enable app notifications."),
      });
    } finally {
      setNativeRequesting(false);
    }
  };

  const handleTestSound = async () => {
    setTestingSound(true);
    setTestFeedback(null);
    const result = await playNotificationSound({ force: true });
    setTestingSound(false);
    if (result.ok) {
      setTestFeedback({
        tone: "ok",
        text: t("تم تشغيل نغمة التنبيه المخصّصة بنجاح.", "Custom notification sound played."),
      });
    } else if (result.reason === "blocked") {
      setTestFeedback({
        tone: "warn",
        text: t("المتصفح منع التشغيل التلقائي — اضغط مرة أخرى أو ارفع صوت الوسائط.", "Playback blocked by browser — tap again or raise media volume."),
      });
    } else {
      setTestFeedback({
        tone: "error",
        text: t("تعذر تشغيل ملف النغمة (/notification.mp3).", "Could not play /notification.mp3."),
      });
    }
  };

  const handleSendTestNotification = async () => {
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const res = await fetch("/api/notifications/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "failed");
      window.dispatchEvent(new Event("siraj:notification-received"));
      void playNotificationSound();
      await refreshNotifStatus();

      const webOk = Number(data.webPush?.successCount ?? 0);
      const webTotal = Number(data.webPush?.subscriptionCount ?? 0);
      const fcmOk = Number(data.fcm?.successCount ?? 0);
      const fcmTotal = Number(data.fcm?.tokenCount ?? 0);
      const parts: string[] = [];
      if (!data.webPush?.configured) {
        parts.push(t("مفاتيح VAPID غير مضافة على الخادم", "VAPID keys missing on server"));
      } else {
        parts.push(t(`المتصفح/PWA: ${webOk}/${webTotal}`, `Web Push: ${webOk}/${webTotal}`));
      }
      if (!data.fcm?.configured) {
        parts.push(t("مفاتيح Firebase غير مضافة على الخادم", "Firebase keys missing on server"));
      } else {
        parts.push(t(`تطبيق أندرويد: ${fcmOk}/${fcmTotal}`, `Android FCM: ${fcmOk}/${fcmTotal}`));
      }
      const deliveredAny = webOk > 0 || fcmOk > 0;
      setTestFeedback({
        tone: deliveredAny ? "ok" : "warn",
        text: deliveredAny
          ? t(`أُرسل الإشعار التجريبي (${parts.join(" · ")}).`, `Test sent (${parts.join(" · ")}).`)
          : t(`حُفظ في الجرس فقط — لم يُسلَّم لشريط الهاتف (${parts.join(" · ")}). فعّل إشعارات هذا الجهاز أولًا.`, `Saved in bell only — not delivered to device tray (${parts.join(" · ")}). Enable device notifications first.`),
      });
    } catch {
      setTestFeedback({
        tone: "error",
        text: t("تعذر إرسال الإشعار التجريبي.", "Could not send test notification."),
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveName = async () => {
    setNameSaving(true);
    try {
      const res = await fetch("/api/auth/update-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "failed");
      notify(t("تم الحفظ بنجاح", "Saved successfully"), "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "failed", "error");
    } finally {
      setNameSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setPwSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "failed");
      notify(t("تم التحديث بنجاح", "Updated successfully"), "success");
      setCurrentPw("");
      setNewPw("");
    } catch (e) {
      notify(e instanceof Error ? e.message : "failed", "error");
    } finally {
      setPwSaving(false);
    }
  };

  const sections = [
    {
      icon: <User size={18} />,
      title: t("معلومات الحساب", "Account Information"),
      content: (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("الاسم", "Name")}</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:border-emerald-500 transition-colors"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("البريد الإلكتروني", "Email")}</label>
            <input
              type="email"
              value={user?.email || ""}
              disabled
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none opacity-60 cursor-not-allowed"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleSaveName}
              disabled={nameSaving || !name.trim()}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-medium rounded-xl transition-colors"
            >
              {nameSaving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التغييرات", "Save Changes")}
            </button>
          </div>
        </div>
      ),
    },
    {
      icon: <Globe size={18} />,
      title: t("اللغة", "Language"),
      content: (
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">{t("لغة الواجهة", "Interface Language")}</p>
            <p className="text-base text-gray-500 dark:text-gray-400 mt-0.5">{t("الحالية:", "Current:")} {lang === "ar" ? "العربية" : "English"}</p>
          </div>
          <button
            onClick={toggleLang}
            className="px-4 py-2 bg-gray-100 dark:bg-gray-800 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
          >
            {lang === "ar" ? "English" : "العربية"}
          </button>
        </div>
      ),
    },
    {
      icon: <Moon size={18} />,
      title: t("المظهر", "Appearance"),
      content: (
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">{t("الوضع الداكن", "Dark Mode")}</p>
            <p className="text-base text-gray-500 dark:text-gray-400 mt-0.5">{t("الحالي:", "Current:")} {theme === "dark" ? t("داكن", "Dark") : t("فاتح", "Light")}</p>
          </div>
          <button
            onClick={toggleTheme}
            className={`relative w-12 h-6 rounded-full transition-colors duration-200 ${theme === "dark" ? "bg-emerald-600" : "bg-gray-300"}`}
          >
            <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${theme === "dark" ? "start-6.5 translate-x-0" : "start-0.5"}`} />
          </button>
        </div>
      ),
    },
    {
      icon: <Volume2 size={18} />,
      title: t("التنبيهات", "Notifications"),
      content: (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {t("إشعارات هذا الجهاز (شريط الهاتف)", "Device push notifications")}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                {push.status === "subscribed"
                  ? t("مفعّلة على هذا المتصفح", "Enabled on this browser")
                  : push.status === "denied"
                    ? t("مرفوضة من إعدادات المتصفح — فعّلها من أيقونة القفل بجانب الرابط", "Blocked in browser settings — allow it from site settings")
                    : push.status === "unsupported"
                      ? t("هذا المتصفح لا يدعم إشعارات الويب (على iPhone ثبّت الموقع على الشاشة الرئيسية)", "This browser does not support Web Push (on iPhone add to Home Screen)")
                      : t("غير مفعّلة بعد على هذا الجهاز", "Not enabled on this device yet")}
              </p>
              {notifStatus && (
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                  {t(
                    `الأجهزة المرتبطة بحسابك: ${notifStatus.webSubscriptionCount} متصفح/PWA · ${notifStatus.nativeDeviceCount} تطبيق أندرويد`,
                    `Linked devices: ${notifStatus.webSubscriptionCount} browser/PWA · ${notifStatus.nativeDeviceCount} Android app`,
                  )}
                </p>
              )}
              {notifStatus && !notifStatus.vapidConfigured && (
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                  {t("تنبيه: مفاتيح VAPID غير مضافة على الخادم بعد.", "Warning: VAPID keys are not configured on this server yet.")}
                </p>
              )}
              {push.error && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1">{push.error}</p>
              )}
            </div>

            {push.status !== "unsupported" && push.status !== "loading" && push.status !== "denied" && (
              <button
                type="button"
                onClick={() => void handleEnableWebPush()}
                disabled={push.registering}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-60 ${
                  push.status === "subscribed"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-emerald-700 hover:bg-emerald-800 text-white"
                }`}
              >
                {push.registering ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : push.status === "subscribed" ? (
                  <BellRing size={16} />
                ) : (
                  <Bell size={16} />
                )}
                {push.registering
                  ? t("جارٍ التفعيل...", "Enabling...")
                  : push.status === "subscribed"
                    ? t("إعادة مزامنة الجهاز", "Re-sync device")
                    : t("تفعيل إشعارات الجهاز", "Enable notifications")}
              </button>
            )}
          </div>

          {nativePermission !== null && nativePermission !== "granted" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
              <p className="text-sm text-amber-800 dark:text-amber-300">
                {nativePermission === "denied"
                  ? t("إذن إشعارات التطبيق مرفوض — فعّله من إعدادات أندرويد.", "App notification permission denied — allow it in Android settings.")
                  : t("إذن إشعارات تطبيق أندرويد غير مفعّل بعد.", "Android app notification permission is not enabled yet.")}
              </p>
              <button
                type="button"
                onClick={() => void handleEnableNative()}
                disabled={nativeRequesting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-60"
              >
                <Smartphone size={15} />
                {nativeRequesting ? t("جارٍ التفعيل...", "Enabling...") : t("تفعيل إشعارات التطبيق", "Enable app alerts")}
              </button>
            </div>
          )}

          <div className="border-t border-gray-100 pt-4 dark:border-gray-800 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {t("نغمة التنبيهات المخصصة", "Custom notification sound")}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                {t(
                  "تعمل فورًا داخل المنصة، وفي تطبيق أندرويد بعد تثبيت النسخة المحدّثة؛ أما المتصفح المغلق فيستخدم نغمة النظام.",
                  "Plays immediately inside the app, and in background after rebuilding Android APK; closed browsers use system sound.",
                )}
              </p>
              <AndroidDownloadLink variant="settings" />
              {soundError && (
                <p className="text-sm text-red-600 dark:text-red-400 mt-1">{soundError}</p>
              )}
            </div>
            {!soundLoaded ? (
              <span className="text-sm text-gray-400 dark:text-gray-500 whitespace-nowrap">
                {t("جارٍ التحميل...", "Loading...")}
              </span>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                aria-label={t("نغمة التنبيهات المخصصة", "Custom notification sound")}
                onClick={() => void handleToggleSound()}
                disabled={soundSaving}
                className={`relative w-12 h-6 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60 ${
                  soundEnabled ? "bg-emerald-600" : "bg-gray-300 dark:bg-gray-600"
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${
                    soundEnabled ? "start-6.5 translate-x-0" : "start-0.5"
                  }`}
                />
              </button>
            )}
          </div>

          <div className="border-t border-gray-100 pt-4 dark:border-gray-800 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleTestSound()}
              disabled={testingSound}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              {testingSound ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
              {t("تجربة النغمة", "Test sound")}
            </button>
            <button
              type="button"
              onClick={() => void handleSendTestNotification()}
              disabled={sendingTest}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
            >
              {sendingTest ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              {sendingTest ? t("جارٍ الإرسال...", "Sending...") : t("إرسال إشعار تجريبي", "Send test notification")}
            </button>
          </div>

          {testFeedback && (
            <p
              className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm ${
                testFeedback.tone === "ok"
                  ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : testFeedback.tone === "warn"
                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
              }`}
            >
              {testFeedback.tone === "ok" ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              ) : (
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
              )}
              <span>{testFeedback.text}</span>
            </p>
          )}
        </div>
      ),
    },
    {
      icon: <Shield size={18} />,
      title: t("الخصوصية والأمان", "Privacy & Security"),
      content: (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("كلمة المرور الحالية", "Current Password")}</label>
            <input
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:border-emerald-500 transition-colors"
              placeholder="••••••••"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("كلمة المرور الجديدة", "New Password")}</label>
            <input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:border-emerald-500 transition-colors"
              placeholder="••••••••"
              minLength={8}
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleChangePassword}
              disabled={pwSaving || !currentPw || !newPw || newPw.length < 8}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-medium rounded-xl transition-colors"
            >
              {pwSaving ? t("جارٍ التحديث...", "Updating...") : t("تحديث كلمة المرور", "Update Password")}
            </button>
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="py-10 sm:py-14">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 mb-8">
          <Link href="/dashboard" className="hover:text-emerald-600 dark:hover:text-emerald-400">{t("لوحة التحكم", "Dashboard")}</Link>
          <span>/</span>
          <span className="text-gray-900 dark:text-white">{t("الإعدادات", "Settings")}</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-8">
          {t("الإعدادات", "Settings")}
        </h1>

        <div className="space-y-6">
          {sections.map((section, i) => (
            <div key={i} className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 p-6">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  {section.icon}
                </div>
                <h2 className="font-semibold text-gray-900 dark:text-white">{section.title}</h2>
              </div>
              {section.content}
            </div>
          ))}

          {/* Danger Zone */}
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-red-200/60 dark:border-red-900/30 p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400">
                <LogOut size={18} />
              </div>
              <h2 className="font-semibold text-gray-900 dark:text-white">{t("تسجيل الخروج", "Logout")}</h2>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {t("قم بتسجيل الخروج من حسابك على هذا الجهاز.", "Sign out of your account on this device.")}
            </p>
            <button
              onClick={logout}
              className="px-5 py-2.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 text-sm font-medium rounded-xl transition-colors border border-red-200 dark:border-red-900/30"
            >
              {t("تسجيل الخروج", "Sign Out")}
            </button>
          </div>
        </div>
      </div>
      <SirajDialog {...dialog} />
    </div>
  );
}
