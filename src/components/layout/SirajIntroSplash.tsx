"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/lang-context";

const INTRO_SESSION_KEY = "siraj_intro_seen_v1";
const INTRO_HOLD_MS = 2000;
const INTRO_EXIT_MS = 600;
const SKIP_GUARD_MS = 900;

type IntroPhase = "hidden" | "enter" | "exit";

export default function SirajIntroSplash() {
  const { lang } = useLang();
  const [phase, setPhase] = useState<IntroPhase>("hidden");
  const timersRef = useRef<number[]>([]);
  const startedAtRef = useRef<number>(0);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const dismissNow = useCallback(() => {
    // Prevent accidental thumb taps during launch from cutting off the intro early.
    if (Date.now() - startedAtRef.current < SKIP_GUARD_MS) return;
    clearTimers();
    document.documentElement.classList.remove("siraj-intro-pending");
    setPhase((prev) => (prev === "hidden" ? "hidden" : "exit"));
    const doneId = window.setTimeout(() => {
      setPhase("hidden");
    }, 450);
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
    const exitMs = reduced ? 380 : INTRO_EXIT_MS;

    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      startedAtRef.current = Date.now();
      setPhase("enter");

      innerRaf = window.requestAnimationFrame(() => {
        html.classList.remove("siraj-intro-pending");
      });

      const exitId = window.setTimeout(() => {
        setPhase("exit");
      }, INTRO_HOLD_MS);

      const doneId = window.setTimeout(() => {
        setPhase("hidden");
      }, INTRO_HOLD_MS + exitMs);

      timersRef.current = [exitId, doneId];
    });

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
          "radial-gradient(ellipse 80% 62% at 50% 43%, #08543e 0%, #032f23 36%, #022119 66%, #01140f 100%)",
        opacity: isExiting ? 0 : 1,
        transform: isExiting ? "scale(1.03)" : "scale(1)",
        transition:
          "opacity 560ms cubic-bezier(0.22, 1, 0.36, 1), transform 600ms cubic-bezier(0.22, 1, 0.36, 1)",
        pointerEvents: isExiting ? "none" : "auto",
        touchAction: "none",
      }}
      className="fixed inset-0 z-[200] flex cursor-pointer select-none flex-col items-center justify-center overflow-hidden px-[24px]"
    >
      {/* Subtle architectural golden corner frames */}
      <div
        aria-hidden="true"
        style={{
          top: "calc(18px + env(safe-area-inset-top, 0px))",
          right: "18px",
          borderTop: "1px solid rgba(230, 199, 109, 0.5)",
          borderRight: "1px solid rgba(230, 199, 109, 0.5)",
        }}
        className="siraj-intro-corner pointer-events-none absolute h-[26px] w-[26px]"
      />
      <div
        aria-hidden="true"
        style={{
          top: "calc(18px + env(safe-area-inset-top, 0px))",
          left: "18px",
          borderTop: "1px solid rgba(230, 199, 109, 0.5)",
          borderLeft: "1px solid rgba(230, 199, 109, 0.5)",
        }}
        className="siraj-intro-corner pointer-events-none absolute h-[26px] w-[26px]"
      />
      <div
        aria-hidden="true"
        style={{
          bottom: "calc(18px + env(safe-area-inset-bottom, 0px))",
          right: "18px",
          borderBottom: "1px solid rgba(230, 199, 109, 0.5)",
          borderRight: "1px solid rgba(230, 199, 109, 0.5)",
        }}
        className="siraj-intro-corner pointer-events-none absolute h-[26px] w-[26px]"
      />
      <div
        aria-hidden="true"
        style={{
          bottom: "calc(18px + env(safe-area-inset-bottom, 0px))",
          left: "18px",
          borderBottom: "1px solid rgba(230, 199, 109, 0.5)",
          borderLeft: "1px solid rgba(230, 199, 109, 0.5)",
        }}
        className="siraj-intro-corner pointer-events-none absolute h-[26px] w-[26px]"
      />

      {/* Refined double 8-point Islamic geometric rosette */}
      <svg
        aria-hidden="true"
        viewBox="0 0 400 400"
        className="siraj-intro-rosette pointer-events-none absolute left-1/2 top-[43%] h-[360px] w-[360px] sm:h-[460px] sm:w-[460px]"
      >
        <g fill="none" stroke="rgba(232, 200, 108, 0.16)" strokeWidth="0.9">
          <rect x="86" y="86" width="228" height="228" rx="3" />
          <rect x="86" y="86" width="228" height="228" rx="3" transform="rotate(45 200 200)" />
        </g>
        <g fill="none" stroke="rgba(110, 231, 183, 0.11)" strokeWidth="0.8">
          <rect x="108" y="108" width="184" height="184" rx="2" transform="rotate(22.5 200 200)" />
          <circle cx="200" cy="200" r="158" />
          <circle cx="200" cy="200" r="184" strokeDasharray="3 9" />
        </g>
        <g fill="rgba(245, 215, 142, 0.25)">
          <circle cx="200" cy="16" r="2.2" />
          <circle cx="200" cy="384" r="2.2" />
          <circle cx="16" cy="200" r="2.2" />
          <circle cx="384" cy="200" r="2.2" />
        </g>
      </svg>

      {/* Centerpiece */}
      <div className="relative -mt-[5vh] flex flex-col items-center">
        {/* Ambient golden-emerald lantern motes */}
        <span
          aria-hidden="true"
          style={{ left: "8%", top: "24%", animationDelay: "0.15s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[4px] w-[4px] rounded-full bg-[#f8e1a0] shadow-[0_0_10px_#f8e1a0]"
        />
        <span
          aria-hidden="true"
          style={{ right: "6%", top: "14%", animationDelay: "0.38s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[3.5px] w-[3.5px] rounded-full bg-[#6ee7b7] shadow-[0_0_10px_#6ee7b7]"
        />
        <span
          aria-hidden="true"
          style={{ left: "22%", bottom: "45%", animationDelay: "0.55s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[3px] w-[3px] rounded-full bg-[#f5d78e] shadow-[0_0_8px_#f5d78e]"
        />
        <span
          aria-hidden="true"
          style={{ right: "18%", bottom: "38%", animationDelay: "0.28s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[2.5px] w-[2.5px] rounded-full bg-[#f8e1a0] shadow-[0_0_8px_#f8e1a0]"
        />
        <span
          aria-hidden="true"
          style={{ left: "44%", top: "4%", animationDelay: "0.68s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[2.5px] w-[2.5px] rounded-full bg-[#a7f3d0] shadow-[0_0_8px_#a7f3d0]"
        />
        <span
          aria-hidden="true"
          style={{ right: "32%", top: "30%", animationDelay: "0.82s" }}
          className="siraj-intro-mote pointer-events-none absolute h-[2px] w-[2px] rounded-full bg-[#f5d78e] shadow-[0_0_6px_#f5d78e]"
        />

        {/* Multi-layered luxury astrolabe medallion */}
        <div className="relative flex h-[176px] w-[176px] items-center justify-center">
          {/* Outer emerald ambient halo */}
          <div
            aria-hidden="true"
            style={{
              background:
                "radial-gradient(circle, rgba(16,185,129,0.48) 0%, rgba(6,95,70,0.28) 38%, rgba(2,44,34,0) 72%)",
            }}
            className="siraj-intro-halo pointer-events-none absolute -inset-[44px] rounded-full"
          />

          {/* Warm amber-gold core glow evoking the lit lantern ("سراج") */}
          <div
            aria-hidden="true"
            style={{
              background:
                "radial-gradient(circle, rgba(245,215,142,0.42) 0%, rgba(212,175,55,0.16) 44%, rgba(212,175,55,0) 72%)",
            }}
            className="siraj-intro-warm-core pointer-events-none absolute -inset-[10px] rounded-full"
          />

          {/* Rotating liquid-gold light chase rim (pure CSS — works on every WebView) */}
          <div
            aria-hidden="true"
            style={{
              background:
                "conic-gradient(from 0deg, rgba(245,215,142,0) 0deg, rgba(245,215,142,0.75) 55deg, rgba(110,231,183,0.45) 110deg, rgba(245,215,142,0) 170deg, rgba(245,215,142,0) 360deg)",
              padding: "1.5px",
              WebkitMask:
                "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
            }}
            className="siraj-intro-orbit pointer-events-none absolute inset-[1px] rounded-full"
          />

          {/* Solid gold self-drawing SVG ring (avoids url(#gradient) bugs on Android WebView) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 176 176"
            style={{ filter: "drop-shadow(0 0 6px rgba(240, 208, 123, 0.5))" }}
            className="pointer-events-none absolute inset-0 h-[176px] w-[176px] -rotate-90"
          >
            <circle
              cx="88"
              cy="88"
              r="80"
              fill="none"
              stroke="rgba(230, 199, 109, 0.22)"
              strokeWidth="1"
            />
            <circle
              cx="88"
              cy="88"
              r="80"
              fill="none"
              stroke="#edd07b"
              strokeWidth="2.4"
              strokeLinecap="round"
              className="siraj-intro-ring"
            />
          </svg>

          {/* Dark emerald glass bezel hugging the pearl emblem */}
          <div
            style={{
              background:
                "radial-gradient(circle at 50% 25%, rgba(16,185,129,0.22) 0%, rgba(2,44,34,0.88) 72%)",
              border: "1px solid rgba(237, 208, 123, 0.48)",
              boxShadow:
                "0 18px 46px -10px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -4px 12px rgba(0,0,0,0.45)",
            }}
            className="siraj-intro-emblem relative flex h-[142px] w-[142px] items-center justify-center rounded-full"
          >
            {/* Pearl-ivory emblem disc */}
            <div
              style={{
                background:
                  "radial-gradient(circle at 32% 24%, #fffdf8 0%, #f4fbf7 58%, #dceee3 100%)",
                border: "1.5px solid rgba(212, 175, 55, 0.72)",
                boxShadow:
                  "0 0 0 1px rgba(255,255,255,0.25), inset 0 2px 8px rgba(255,255,255,0.95), inset 0 -6px 14px rgba(6,95,70,0.12)",
              }}
              className="relative flex h-[126px] w-[126px] items-center justify-center overflow-hidden rounded-full"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/siraj-logo.png"
                alt="سراج"
                width={1254}
                height={1254}
                decoding="sync"
                loading="eager"
                style={{ transform: "translateY(-2px)" }}
                className="h-[96px] w-[96px] object-contain"
              />
              {/* Diagonal specular glass sheen */}
              <div
                aria-hidden="true"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.82) 50%, rgba(255,255,255,0) 100%)",
                }}
                className="siraj-intro-shimmer pointer-events-none absolute -top-[20px] h-[170px] w-[40px]"
              />
            </div>
          </div>
        </div>

        {/* Brand name with champagne-gold light sweep */}
        <div className="siraj-intro-title-wrap mt-[24px]">
          <h1
            style={{
              fontFamily: "var(--font-heading), system-ui, sans-serif",
              letterSpacing: isEn ? "0.24em" : "0.01em",
              filter: "drop-shadow(0 4px 20px rgba(16, 185, 129, 0.38))",
            }}
            className="siraj-intro-title-sheen text-[44px] font-extrabold leading-[1.15]"
          >
            {isEn ? "SIRAJ" : "سراج"}
          </h1>
        </div>

        {/* Symmetrical ornamental gold divider (explicit dir="ltr" + fixed px widths) */}
        <div
          dir="ltr"
          aria-hidden="true"
          className="siraj-intro-divider mt-[12px] flex items-center justify-center gap-[8px]"
        >
          <span
            style={{
              width: "62px",
              height: "1.5px",
              background:
                "linear-gradient(90deg, rgba(230,199,109,0) 0%, rgba(230,199,109,0.55) 45%, rgba(245,215,142,0.95) 100%)",
            }}
            className="block rounded-full"
          />
          <span
            style={{ width: "3px", height: "3px" }}
            className="block rotate-45 bg-[#edd07b]/80"
          />
          <span
            style={{
              width: "7px",
              height: "7px",
              boxShadow: "0 0 10px rgba(245, 215, 142, 0.85)",
            }}
            className="block rotate-45 bg-[#f5d78e]"
          />
          <span
            style={{ width: "3px", height: "3px" }}
            className="block rotate-45 bg-[#edd07b]/80"
          />
          <span
            style={{
              width: "62px",
              height: "1.5px",
              background:
                "linear-gradient(90deg, rgba(245,215,142,0.95) 0%, rgba(230,199,109,0.55) 55%, rgba(230,199,109,0) 100%)",
            }}
            className="block rounded-full"
          />
        </div>

        {/* Subtitle */}
        <p
          style={{
            fontFamily: "var(--font-heading), system-ui, sans-serif",
            textShadow: "0 2px 12px rgba(0, 0, 0, 0.35)",
          }}
          className="siraj-intro-subtitle mt-[14px] text-[15px] font-semibold tracking-wide text-[#d8f1e5]"
        >
          {isEn ? "Islamic Learning Academy" : "أكاديمية التعليم الإسلامي"}
        </p>

        {/* Sleek progress rail with undistorted luminous leading bead */}
        <div
          aria-hidden="true"
          style={{ width: "176px", height: "2.5px" }}
          className="mt-[30px] flex rounded-full bg-white/15"
        >
          <div
            style={{
              height: "100%",
              background: isEn
                ? "linear-gradient(90deg, rgba(52,211,153,0.45) 0%, #34d399 45%, #f5d78e 100%)"
                : "linear-gradient(270deg, rgba(52,211,153,0.45) 0%, #34d399 45%, #f5d78e 100%)",
              boxShadow: "0 0 10px rgba(52, 211, 153, 0.65)",
            }}
            className="siraj-intro-progress-bar relative rounded-full"
          >
            <span
              style={{
                position: "absolute",
                top: "50%",
                ...(isEn ? { right: "-3px" } : { left: "-3px" }),
                width: "6px",
                height: "6px",
                borderRadius: "9999px",
                transform: "translateY(-50%)",
                backgroundColor: "#fff8dc",
                boxShadow: "0 0 10px 2px rgba(245, 215, 142, 0.9)",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
