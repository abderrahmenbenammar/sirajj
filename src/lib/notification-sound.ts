"use client";

let cachedEnabled: boolean | null = null;
let sharedAudio: HTMLAudioElement | null = null;
let unlockAttempted = false;
let unlockListenersAttached = false;

export type PlaySoundResult =
  | { ok: true }
  | { ok: false; reason: "disabled" | "blocked" | "error" };

export function setNotificationSoundPreference(enabled: boolean): void {
  cachedEnabled = enabled;
}

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!sharedAudio) {
    sharedAudio = new Audio("/notification.mp3");
    sharedAudio.preload = "auto";
    sharedAudio.volume = 0.85;
  }
  return sharedAudio;
}

// Unlocks audio playback on the first user gesture so background polling or
// Service Worker messages can play /notification.mp3 without autoplay blocks.
export function installNotificationAudioUnlock(): () => void {
  if (typeof window === "undefined" || unlockListenersAttached) return () => {};
  unlockListenersAttached = true;

  const tryUnlock = () => {
    if (unlockAttempted) return;
    const audio = getSharedAudio();
    if (!audio) return;
    unlockAttempted = true;
    const prevMuted = audio.muted;
    audio.muted = true;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = prevMuted;
        })
        .catch(() => {
          audio.muted = prevMuted;
          unlockAttempted = false;
        });
    } else {
      audio.muted = prevMuted;
    }
    detach();
  };

  const detach = () => {
    window.removeEventListener("pointerdown", tryUnlock);
    window.removeEventListener("keydown", tryUnlock);
    unlockListenersAttached = false;
  };

  window.addEventListener("pointerdown", tryUnlock, { passive: true });
  window.addEventListener("keydown", tryUnlock, { passive: true });
  return detach;
}

async function isSoundEnabled(): Promise<boolean> {
  if (cachedEnabled !== null) return cachedEnabled;
  try {
    const res = await fetch("/api/auth/update-profile", { cache: "no-store" });
    if (res.ok) {
      const data: unknown = await res.json();
      const value = (data as { notificationSoundEnabled?: unknown } | null)?.notificationSoundEnabled;
      if (typeof value === "boolean") {
        cachedEnabled = value;
        return value;
      }
    }
  } catch {
    // Default to enabled when preference cannot be fetched.
  }
  return cachedEnabled ?? true;
}

export async function playNotificationSound(options?: { force?: boolean }): Promise<PlaySoundResult> {
  try {
    if (!options?.force && !(await isSoundEnabled())) {
      return { ok: false, reason: "disabled" };
    }
    const audio = getSharedAudio();
    if (!audio) return { ok: false, reason: "error" };
    audio.muted = false;
    audio.volume = 0.85;
    audio.currentTime = 0;
    await audio.play();
    return { ok: true };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "NotAllowedError") {
      return { ok: false, reason: "blocked" };
    }
    return { ok: false, reason: "error" };
  }
}