"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/lang-context";

const INTRO_SESSION_KEY = "siraj_intro_seen_v1";

type IntroPhase = "hidden" | "enter" | "exit";

export default function SirajIntroSplash() {
  const { lang } = useLang();
  const [phase, setPhase] = useState<IntroPhase>("hidden");
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const dismissNow = useCallback(() => {
    clearTimers();
    document.documentElement.classList.remove("siraj-intro-pending");
    setPhase((prev) => (prev === "hidden" ? "hidden" : "exit"));
    const doneId = window.setTimeout(() => {
      setPhase("hidden");
    }, 420);
    timersRef.current.push(doneId);
  }, [clearTimers]);

  useEffect(() => {
    const html = document.documentElement;
    let shouldPlay = false;
    try {
      shouldPlay =
        html.classList.contains("siraj-intro-pending") ||
        window.sessionStorage.getItem(INTRO_SESSION_KEY) !== "1";
      if (shouldPlay) {
        window.sessionStorage.setItem(INTRO_SESSION_KEY, "1");
      }
    } catch {
      shouldPlay = false;
    }

    if (!shouldPlay) {
      html.classList.remove("siraj-intro-pending");
      return;
    }

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      setPhase("enter");
      innerRaf = window.requestAnimationFrame(() => {
        html.classList.remove("siraj-intro-pending");
      });
    });

    const holdMs = reduced ? 480 : 1820;
    const exitMs = reduced ? 320 : 520;

    const exitId = window.setTimeout(() => {
      setPhase("exit");
    }, holdMs);

    const doneId = window.setTimeout(() => {
      setPhase("hidden");
    }, holdMs + exitMs);

    timersRef.current = [exitId, doneId];

    return () => {
      window.cancelAnimationFrame(outerRaf);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
      clearTimers();
    };
  }, [clearTimers]);

  if (phase === "hidden") return null;

  const isEn = lang === "en";
  const isExiting = phase === "exit";

  return (
    <div
      dir={isEn ? "ltr" : "rtl"}
      role="presentation"
      aria-hidden={isExiting}
      onClick={dismissNow}
      style={{
        background:
          "radial-gradient(ellipse 75% 60% at 50% 44%, #065f46 0%, #033528 38%, #022c22 68%, #011812 100%)",
        opacity: isExiting ? 0 : 1,
        transform: isExiting ? "scale(1.035)" : "scale(1)",
        transition: "opacity 500ms cubic-bezier(0.22, 1, 0.36, 1), transform 520ms cubic-bezier(0.22, 1, 0.36, 1)",
        pointerEvents: isExiting ? "none" : "auto",
        touchAction: "none",
      }}
      className="fixed inset-0 z-[200] flex cursor-pointer select-none flex-col items-center justify-center overflow-hidden px-6"
    >
      {/* Subtle 8-point Islamic geometric rosette */}
      <svg
        aria-hidden="true"
        viewBox="0 0 360 360"
        className="siraj-intro-rosette pointer-events-none absolute left-1/2 top-[44%] h-[340px] w-[340px] sm:h-[420px] sm:w-[420px]"
      >
        <g fill="none" stroke="rgba(212, 175, 55, 0.14)" strokeWidth="0.9">
          <rect x="78" y="78" width="204" height="204" rx="2" />
          <rect x="78" y="78" width="204" height="204" rx="2" transform="rotate(45 180 180)" />
        </g>
        <g fill="none" stroke="rgba(110, 231, 183, 0.11)" strokeWidth="0.8">
          <circle cx="180" cy="180" r="144" />
          <circle cx="180" cy="180" r="168" strokeDasharray="3 8" />
        </g>
      </svg>

      {/* Centerpiece */}
      <div className="relative flex flex-col items-center -mt-[6vh]">
        {/* Ambient golden-emerald lantern motes */}
        <span
          aria-hidden="true"
          style={{ left: "14%", top: "28%", animationDelay: "0.25s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[4px] w-[4px] rounded-full bg-[#f5d78e] shadow-[0_0_8px_#f5d78e]"
        />
        <span
          aria-hidden="true"
          style={{ right: "12%", top: "18%", animationDelay: "0.52s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[3px] w-[3px] rounded-full bg-[#6ee7b7] shadow-[0_0_8px_#6ee7b7]"
        />
        <span
          aria-hidden="true"
          style={{ left: "26%", bottom: "42%", animationDelay: "0.72s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[3px] w-[3px] rounded-full bg-[#f5d78e] shadow-[0_0_6px_#f5d78e]"
        />

        {/* Luminous medallion */}
        <div className="relative flex h-[156px] w-[156px] items-center justify-center">
          {/* Breathing radial glow */}
          <div
            aria-hidden="true"
            style={{
              background:
                "radial-gradient(circle, rgba(16,185,129,0.42) 0%, rgba(212,175,55,0.20) 42%, rgba(2,44,34,0) 74%)",
            }}
            className="siraj-intro-halo pointer-events-none absolute -inset-[36px] rounded-full"
          />

          {/* Self-drawing champagne gold ring */}
          <svg
            aria-hidden="true"
            viewBox="0 0 156 156"
            className="pointer-events-none absolute inset-0 h-[156px] w-[156px] -rotate-90"
          >
            <defs>
              <linearGradient id="sirajGoldRing" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f5d78e" />
                <stop offset="50%" stopColor="#d4af37" />
                <stop offset="100%" stopColor="#6ee7b7" />
              </linearGradient>
            </defs>
            <circle
              cx="78"
              cy="78"
              r="70"
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1.5"
            />
            <circle
              cx="78"
              cy="78"
              r="70"
              fill="none"
              stroke="url(#sirajGoldRing)"
              strokeWidth="2.2"
              strokeLinecap="round"
              className="siraj-intro-ring"
            />
          </svg>

          {/* Pearl disc matching native Android splash medallion */}
          <div
            style={{
              background:
                "radial-gradient(circle at 34% 28%, #ffffff 0%, #f4fbf7 62%, #e1f1e8 100%)",
              boxShadow:
                "0 14px 40px -10px rgba(0,0,0,0.55), 0 0 0 1px rgba(212,175,55,0.45), inset 0 2px 6px rgba(255,255,255,0.9)",
            }}
            className="siraj-intro-emblem relative flex h-[126px] w-[126px] items-center justify-center overflow-hidden rounded-full"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/siraj-logo.png"
              alt="سراج"
              width={1254}
              height={1254}
              decoding="sync"
              loading="eager"
              style={{ transform: "translateY(-2.5px)" }}
              className="h-[96px] w-[96px] object-contain"
            />
            {/* Diagonal specular sheen */}
            <div
              aria-hidden="true"
              style={{
                background:
                  "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.72) 50%, rgba(255,255,255,0) 100%)",
              }}
              className="siraj-intro-shimmer pointer-events-none absolute -top-[20px] h-[170px] w-[38px]"
            />
          </div>
        </div>

        {/* Brand name */}
        <h1
          style={{
            fontFamily: "var(--font-heading), system-ui, sans-serif",
            letterSpacing: isEn ? "0.22em" : "0.02em",
            textShadow: "0 4px 24px rgba(16, 185, 129, 0.35)",
          }}
          className="siraj-intro-title mt-[22px] text-[36px] font-extrabold leading-none text-[#f6fcf9]"
        >
          {isEn ? "SIRAJ" : "سراج"}
        </h1>

        {/* Ornamental gold divider */}
        <div
          aria-hidden="true"
          className="siraj-intro-divider mt-[14px] flex w-[144px] items-center justify-center gap-[8px]"
        >
          <span
            className="h-[1px] flex-1"
            style={{
              background: "linear-gradient(90deg, rgba(212,175,55,0) 0%, rgba(212,175,55,0.8) 100%)",
            }}
          />
          <span className="h-[5px] w-[5px] rotate-45 bg-[#e6c76d] shadow-[0_0_8px_rgba(230,199,109,0.75)]" />
          <span
            className="h-[1px] flex-1"
            style={{
              background: "linear-gradient(90deg, rgba(212,175,55,0.8) 0%, rgba(212,175,55,0) 100%)",
            }}
          />
        </div>

        {/* Subtitle */}
        <p
          style={{ fontFamily: "var(--font-heading), system-ui, sans-serif" }}
          className="siraj-intro-subtitle mt-[12px] text-[15px] font-semibold tracking-wide text-[#cbe9dc]"
        >
          {isEn ? "Islamic Learning Academy" : "أكاديمية التعليم الإسلامي"}
        </p>

        {/* Minimal glowing progress hairline */}
        <div
          aria-hidden="true"
          className="mt-[28px] h-[2px] w-[140px] overflow-hidden rounded-full bg-white/15"
        >
          <div
            className="siraj-intro-progress h-full w-full rounded-full"
            style={{
              background: "linear-gradient(90deg, #34d399 0%, #f5d78e 55%, #10b981 100%)",
              boxShadow: "0 0 10px rgba(52, 211, 153, 0.7)",
            }}
          />
        </div>
      </div>
    </div>
  );
}
