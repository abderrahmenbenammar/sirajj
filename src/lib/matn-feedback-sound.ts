"use client";

const SFX_MUTE_KEY = "siraj_matn_sfx_muted";

export type MatnSfxKind = "correct" | "wrong" | "complete" | "tap" | "surprise";

let audioCtx: AudioContext | null = null;
let mutedInMemory: boolean | null = null;

export function isMatnSfxMuted(): boolean {
  if (mutedInMemory !== null) return mutedInMemory;
  if (typeof window === "undefined") return false;
  try {
    mutedInMemory = window.localStorage.getItem(SFX_MUTE_KEY) === "true";
    return mutedInMemory;
  } catch {
    return false;
  }
}

export function setMatnSfxMuted(muted: boolean): void {
  mutedInMemory = muted;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SFX_MUTE_KEY, muted ? "true" : "false");
  } catch {
    // Keep session mute flag even when storage is blocked.
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = "sine",
): void {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

export function playMatnSfx(kind: MatnSfxKind): void {
  if (isMatnSfxMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (kind === "tap") {
      playTone(ctx, 520, 0, 0.055, 0.04, "sine");
    } else if (kind === "surprise") {
      playTone(ctx, 587.33, 0, 0.12, 0.07, "sine");
      playTone(ctx, 880, 0.09, 0.18, 0.07, "triangle");
    } else if (kind === "correct") {
      playTone(ctx, 523.25, 0, 0.14, 0.09, "triangle");
      playTone(ctx, 659.25, 0.08, 0.16, 0.09, "triangle");
      playTone(ctx, 783.99, 0.16, 0.24, 0.08, "sine");
    } else if (kind === "wrong") {
      playTone(ctx, 293.66, 0, 0.16, 0.08, "triangle");
      playTone(ctx, 233.08, 0.11, 0.24, 0.08, "triangle");
    } else if (kind === "complete") {
      playTone(ctx, 523.25, 0, 0.16, 0.09, "triangle");
      playTone(ctx, 659.25, 0.1, 0.16, 0.09, "triangle");
      playTone(ctx, 783.99, 0.2, 0.18, 0.09, "triangle");
      playTone(ctx, 1046.5, 0.31, 0.36, 0.1, "sine");
    }
  } catch {
    // Non-blocking decorative feedback only.
  }
}