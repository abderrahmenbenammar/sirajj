"use client";

import { useCallback, useEffect, useState } from "react";
import { useLang } from "@/lib/lang-context";

export type PushStatus = "loading" | "unsupported" | "denied" | "unsubscribed" | "subscribed";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function keysMatch(existing: ArrayBuffer | null | undefined, target: Uint8Array): boolean {
  if (!existing) return false;
  const current = new Uint8Array(existing);
  if (current.length !== target.length) return false;
  for (let i = 0; i < current.length; i += 1) {
    if (current[i] !== target[i]) return false;
  }
  return true;
}

async function resolveVapidPublicKey(): Promise<string | null> {
  const fromEnv = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const res = await fetch("/api/notifications/status", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { vapidPublicKey?: unknown };
    return typeof data.vapidPublicKey === "string" && data.vapidPublicKey.trim().length > 0
      ? data.vapidPublicKey.trim()
      : null;
  } catch {
    return null;
  }
}

export function usePushSubscription() {
  const { t } = useLang();
  const [status, setStatus] = useState<PushStatus>("loading");
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState("");

  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  const refresh = useCallback(async () => {
    if (!supported) return;
    try {
      if (Notification.permission === "denied") {
        setStatus("denied");
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      setStatus(subscription ? "subscribed" : "unsubscribed");
    } catch {
      setStatus("unsubscribed");
    }
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    const readState = async () => {
      try {
        if (Notification.permission === "denied") {
          if (active) setStatus("denied");
          return;
        }
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (active) setStatus(subscription ? "subscribed" : "unsubscribed");
      } catch {
        if (active) setStatus("unsubscribed");
      }
    };
    void readState();
    return () => {
      active = false;
    };
  }, [supported]);

  const enable = useCallback(async (): Promise<boolean> => {
    if (!supported || registering) return false;
    setRegistering(true);
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "unsubscribed");
        return false;
      }

      const vapidPublicKey = await resolveVapidPublicKey();
      if (!vapidPublicKey) {
        setError(
          t(
            "مفتاح VAPID غير مضبوط في الخادم (أضفه في .env وVercel ثم أعد النشر).",
            "VAPID key is not configured on the server (add it to .env and Vercel, then redeploy).",
          ),
        );
        return false;
      }

      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const readyRegistration = await navigator.serviceWorker.ready;
      const targetKey = urlBase64ToUint8Array(vapidPublicKey);

      let subscription = await readyRegistration.pushManager.getSubscription();
      if (subscription && !keysMatch(subscription.options?.applicationServerKey, targetKey)) {
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
      }
      if (!subscription) {
        subscription = await readyRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: targetKey,
        });
      }

      const response = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) {
        await subscription.unsubscribe().catch(() => undefined);
        throw new Error(`HTTP ${response.status}`);
      }
      setStatus("subscribed");
      return true;
    } catch (err) {
      console.error("[push] failed to enable push notifications", err);
      setError(
        t(
          "تعذر تفعيل الإشعارات الفورية، تأكد من صلاحية الإذن وحاول مجددًا.",
          "Could not enable push notifications. Check permissions and try again.",
        ),
      );
      return false;
    } finally {
      setRegistering(false);
    }
  }, [supported, registering, t]);

  return { status: supported ? status : "unsupported", registering, error, enable, refresh };
}