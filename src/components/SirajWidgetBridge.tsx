"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import {
  clearSirajWidget,
  consumeSirajWidgetRoute,
  isSirajWidgetAvailable,
  syncSirajWidgetNow,
} from "@/lib/siraj-widget";

export default function SirajWidgetBridge() {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const lastSyncRef = useRef(0);

  // Consume deep-link route when student taps the home screen widget
  useEffect(() => {
    if (!isSirajWidgetAvailable()) return;
    let active = true;
    const consumeAndGo = async () => {
      const target = await consumeSirajWidgetRoute();
      if (active && target && target !== pathname) {
        router.push(target);
      }
    };
    void consumeAndGo();

    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: unknown }>).detail;
      const path = detail?.path;
      if (typeof path === "string" && path.startsWith("/") && !path.startsWith("//")) {
        void consumeSirajWidgetRoute();
        router.push(path);
      }
    };

    window.addEventListener("siraj:widget-navigate", onNavigate);
    return () => {
      active = false;
      window.removeEventListener("siraj:widget-navigate", onNavigate);
    };
  }, [pathname, router]);

  // Keep widget synced with backend on login/logout, navigation, foreground/background, and custom events
  useEffect(() => {
    if (!isSirajWidgetAvailable() || isAuthLoading) return;
    if (!isAuthenticated) {
      void clearSirajWidget();
      return;
    }

    const triggerSync = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 3000) return;
      lastSyncRef.current = now;
      void syncSirajWidgetNow();
    };

    triggerSync(false);

    const onForceSync = () => triggerSync(true);
    const onVisibility = () => triggerSync(true);
    const onFocus = () => triggerSync(false);

    window.addEventListener("siraj:widget-sync", onForceSync);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("siraj:widget-sync", onForceSync);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [isAuthenticated, isAuthLoading, pathname]);

  return null;
}