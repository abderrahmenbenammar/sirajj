import { Capacitor, registerPlugin } from "@capacitor/core";

export interface SirajWidgetStatus {
  supported: boolean;
  canPin: boolean;
  smallCount: number;
  mediumCount: number;
  totalCount: number;
}

interface SirajWidgetNative {
  syncState(options: {
    isAuthenticated: boolean;
    streak: number;
    longestStreak: number;
    todayXp: number;
    dailyGoalXp: number;
    streakFreezeCount: number;
    completedToday: boolean;
    frozenToday: boolean;
    dateKey: string;
    weeklyMask: string;
  }): Promise<{ ok: boolean }>;
  clearState(): Promise<{ ok: boolean }>;
  getStatus(): Promise<SirajWidgetStatus>;
  requestPinWidget(options: { size: "small" | "medium" }): Promise<{
    supported: boolean;
    requested: boolean;
  }>;
  consumePendingRoute(): Promise<{ path: string | null }>;
}

const SirajWidget = registerPlugin<SirajWidgetNative>("SirajWidget");

export function isSirajWidgetAvailable(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      Capacitor.isPluginAvailable("SirajWidget")
    );
  } catch {
    return false;
  }
}

export async function syncSirajWidgetNow(): Promise<boolean> {
  if (!isSirajWidgetAvailable()) return false;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Algiers";
    const res = await fetch(`/api/me/widget-summary?tz=${encodeURIComponent(tz)}`, {
      cache: "no-store",
      keepalive: true,
    });
    if (res.status === 401) {
      await SirajWidget.clearState();
      return true;
    }
    if (!res.ok) return false;
    const data = (await res.json()) as {
      ok?: boolean;
      dateKey?: string;
      completedToday?: boolean;
      frozenToday?: boolean;
      streak?: number;
      longestStreak?: number;
      todayXp?: number;
      dailyGoalXp?: number;
      streakFreezeCount?: number;
      weeklyMask?: string;
    };
    if (!data?.ok) return false;
    await SirajWidget.syncState({
      isAuthenticated: true,
      streak: Number(data.streak ?? 0),
      longestStreak: Number(data.longestStreak ?? 0),
      todayXp: Number(data.todayXp ?? 0),
      dailyGoalXp: Number(data.dailyGoalXp ?? 50),
      streakFreezeCount: Number(data.streakFreezeCount ?? 0),
      completedToday: Boolean(data.completedToday),
      frozenToday: Boolean(data.frozenToday),
      dateKey: typeof data.dateKey === "string" ? data.dateKey : "",
      weeklyMask: typeof data.weeklyMask === "string" ? data.weeklyMask : "0000000",
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearSirajWidget(): Promise<void> {
  if (!isSirajWidgetAvailable()) return;
  try {
    await SirajWidget.clearState();
  } catch {
    // Ignore native widget errors on older installs.
  }
}

export async function getSirajWidgetStatus(): Promise<SirajWidgetStatus | null> {
  if (!isSirajWidgetAvailable()) return null;
  try {
    return await SirajWidget.getStatus();
  } catch {
    return null;
  }
}

export async function requestPinSirajWidget(
  size: "small" | "medium",
): Promise<{ supported: boolean; requested: boolean }> {
  if (!isSirajWidgetAvailable()) return { supported: false, requested: false };
  try {
    return await SirajWidget.requestPinWidget({ size });
  } catch {
    return { supported: false, requested: false };
  }
}

export async function consumeSirajWidgetRoute(): Promise<string | null> {
  if (!isSirajWidgetAvailable()) return null;
  try {
    const res = await SirajWidget.consumePendingRoute();
    const path = res?.path;
    if (typeof path === "string" && path.startsWith("/") && !path.startsWith("//")) {
      return path;
    }
    return null;
  } catch {
    return null;
  }
}

export function notifySirajWidgetUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("siraj:widget-sync"));
  }
}