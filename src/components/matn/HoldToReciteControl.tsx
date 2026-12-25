"use client";
import { autoPromptMicrophoneIfNeeded } from "@/lib/mic-permission";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertCircle, Mic, Pencil, RotateCcw } from "lucide-react";
import { useLang } from "@/lib/lang-context";

async function requestMicrophonePermission(): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

type RecitePhase = "idle" | "listening" | "finalizing";

const MAX_AUTO_RESTARTS = 3;
const FINALIZE_TIMEOUT_MS = 1800;
const SHORT_HOLD_MS = 450;

function subscribeNoop(): () => void {
  return () => {};
}

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as SpeechWindow;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

function getIsMountedClient(): boolean {
  return true;
}

function getIsMountedServer(): boolean {
  return false;
}

function getIsSpeechSupportedClient(): boolean {
  return getSpeechCtor() !== null;
}

function getIsSpeechSupportedServer(): boolean {
  return false;
}

function appendSegment(base: string, addition: string): string {
  const left = base.trim();
  const right = addition.trim();
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`;
}

function buildSessionTranscript(results: SpeechRecognitionResultListLike): {
  finalText: string;
  interimText: string;
} {
  let finalText = "";
  let interimText = "";
  let lastFinal = "";

  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    if (!result) continue;
    const transcript = (result[0]?.transcript ?? "").trim();
    if (!transcript) continue;

    if (result.isFinal) {
      if (finalText && transcript.length > finalText.length && transcript.startsWith(finalText)) {
        // Android Chrome can emit cumulative finalized transcripts across indices.
        finalText = transcript;
      } else if (transcript === lastFinal && transcript.includes(" ")) {
        continue;
      } else {
        finalText = appendSegment(finalText, transcript);
      }
      lastFinal = transcript;
    } else {
      interimText = appendSegment(interimText, transcript);
    }
  }

  return { finalText, interimText };
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface HoldToReciteControlProps {
  currentText: string;
  disabled?: boolean;
  onTranscript: (nextText: string) => void;
  onListeningChange?: (listening: boolean) => void;
}

export default function HoldToReciteControl({
  currentText,
  disabled = false,
  onTranscript,
  onListeningChange,
}: HoldToReciteControlProps) {
  const { t } = useLang();
  const isMounted = useSyncExternalStore(
    subscribeNoop,
    getIsMountedClient,
    getIsMountedServer,
  );
  const isSupported = useSyncExternalStore(
    subscribeNoop,
    getIsSpeechSupportedClient,
    getIsSpeechSupportedServer,
  );

  useEffect(() => {
    void autoPromptMicrophoneIfNeeded();
  }, []);
  const [phase, setPhase] = useState<RecitePhase>("idle");
  const [interimText, setInterimText] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [shortTapHint, setShortTapHint] = useState(false);
  const [manualEdit, setManualEdit] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const isHoldingRef = useRef(false);
  const hadErrorRef = useRef(false);
  const mountedRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef(0);
  const sessionStartedAtRef = useRef(0);
  const restartsRef = useRef(0);
  const baseTextRef = useRef("");
  const sessionFinalRef = useRef("");
  const sessionInterimRef = useRef("");
  const currentTextRef = useRef(currentText);
  const onTranscriptRef = useRef(onTranscript);
  const onListeningChangeRef = useRef(onListeningChange);
  const finalizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    currentTextRef.current = currentText;
  }, [currentText]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onListeningChangeRef.current = onListeningChange;
  }, [onListeningChange]);

  const clearFinalizeTimer = useCallback(() => {
    if (finalizeTimerRef.current !== null) {
      clearTimeout(finalizeTimerRef.current);
      finalizeTimerRef.current = null;
    }
  }, []);

  const clearElapsedTimer = useCallback(() => {
    if (elapsedTimerRef.current !== null) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const commitPendingSession = useCallback(() => {
    const pending = sessionFinalRef.current || sessionInterimRef.current;
    if (pending.length > 0) {
      const next = appendSegment(baseTextRef.current, pending);
      baseTextRef.current = next;
      onTranscriptRef.current(next);
    }
    sessionFinalRef.current = "";
    sessionInterimRef.current = "";
  }, []);

  const endHoldSession = useCallback(() => {
    if (!isHoldingRef.current) return;
    isHoldingRef.current = false;
    activePointerIdRef.current = null;
    clearElapsedTimer();

    const instance = recognitionRef.current;
    if (!instance) {
      clearFinalizeTimer();
      setPhase("idle");
      setElapsedSec(0);
      setInterimText("");
      onListeningChangeRef.current?.(false);
      return;
    }

    setPhase("finalizing");
    clearFinalizeTimer();
    finalizeTimerRef.current = setTimeout(() => {
      finalizeTimerRef.current = null;
      const stuck = recognitionRef.current;
      recognitionRef.current = null;
      if (stuck) {
        stuck.onresult = null;
        stuck.onerror = null;
        stuck.onend = null;
        try {
          stuck.abort();
        } catch {
          // Ignore abort errors on stuck instances.
        }
      }
      commitPendingSession();
      if (!mountedRef.current) return;
      setPhase("idle");
      setElapsedSec(0);
      setInterimText("");
      onListeningChangeRef.current?.(false);
    }, FINALIZE_TIMEOUT_MS);

    try {
      instance.stop();
    } catch {
      // Finalization timer or onend will recover state.
    }
  }, [clearElapsedTimer, clearFinalizeTimer, commitPendingSession]);

  const beginHoldSession = useCallback(() => {
    if (disabled || isHoldingRef.current || recognitionRef.current) return;
    const SpeechCtor = getSpeechCtor();
    if (!SpeechCtor) {
      setVoiceError(
        t(
          "المتصفح الحالي لا يدعم التسميع الصوتي المباشر. استخدم Chrome أو Edge أو Safari.",
          "Your browser does not support live voice input. Try Chrome, Edge, or Safari.",
        ),
      );
      return;
    }

    setVoiceError(null);
    setShortTapHint(false);
    setInterimText("");
    setElapsedSec(0);
    setManualEdit(false);

    isHoldingRef.current = true;
    hadErrorRef.current = false;
    restartsRef.current = 0;
    holdStartedAtRef.current = Date.now();
    baseTextRef.current = currentTextRef.current.trimEnd();
    sessionFinalRef.current = "";
    sessionInterimRef.current = "";

    const launchInstance = () => {
      const recognition = new SpeechCtor();
      recognition.lang = "ar-SA";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      sessionStartedAtRef.current = Date.now();

      recognition.onresult = (event) => {
        if (!mountedRef.current) return;
        const { finalText, interimText: nextInterim } = buildSessionTranscript(event.results);
        sessionFinalRef.current = finalText;
        sessionInterimRef.current = nextInterim;
        setInterimText(nextInterim);
        if (finalText.length > 0) {
          onTranscriptRef.current(appendSegment(baseTextRef.current, finalText));
        }
      };

      recognition.onerror = (event) => {
      setPhase("idle");
        if (!mountedRef.current) return;
        if (event.error === "aborted") return;

        hadErrorRef.current = true;
        isHoldingRef.current = false;

        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError(
            t(
              "تم رفض إذن الميكروفون. فعّله من إعدادات Chrome ← إعدادات المواقع الإلكترونية ← الميكروفون لموقع syraj.me.",
              "Microphone permission denied. Allow it from your browser site settings.",
            ),
          );
        } else if (event.error === "no-speech") {
          if (Date.now() - holdStartedAtRef.current < SHORT_HOLD_MS) {
            setShortTapHint(true);
          } else {
            setVoiceError(
              t(
                "لم يُلتقط أي صوت. أبقِ إصبعك على الزر أثناء الكلام وتأكد من الميكروفون.",
                "No speech detected. Keep holding while speaking and check your microphone.",
              ),
            );
          }
        } else if (event.error === "audio-capture") {
          setVoiceError(
            t(
              "لم يُعثر على ميكروفون متصل بجهازك.",
              "No microphone was found on your device.",
            ),
          );
        } else if (event.error === "network") {
          setVoiceError(
            t(
              "تعذر الاتصال بخدمة التعرّف الصوتي. تحقق من الإنترنت وحاول مجددًا.",
              "Speech recognition network error. Check your connection and try again.",
            ),
          );
        } else {
          setVoiceError(
            t(
              "تعذر تشغيل التسميع الصوتي حاليًا. حاول مجددًا.",
              "Could not start voice recitation. Please try again.",
            ),
          );
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (!mountedRef.current) return;

        const hadSpeech = (sessionFinalRef.current || sessionInterimRef.current).length > 0;
        commitPendingSession();

        const canRestart =
          isHoldingRef.current &&
          !hadErrorRef.current &&
          Date.now() - sessionStartedAtRef.current > 800 &&
          restartsRef.current < MAX_AUTO_RESTARTS;

        if (canRestart) {
          restartsRef.current += 1;
          try {
            launchInstance();
            return;
          } catch {
            // Fall through to clean shutdown below.
          }
        }

        const wasShortHold = Date.now() - holdStartedAtRef.current < SHORT_HOLD_MS;
        clearFinalizeTimer();
        clearElapsedTimer();
        isHoldingRef.current = false;
        activePointerIdRef.current = null;
        setPhase("idle");
        setInterimText("");
        setElapsedSec(0);
        onListeningChangeRef.current?.(false);

        if (!hadSpeech && !hadErrorRef.current && wasShortHold) {
          setShortTapHint(true);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    };

    try {
      launchInstance();
      setPhase("listening");
      onListeningChangeRef.current?.(true);
      clearElapsedTimer();
      elapsedTimerRef.current = setInterval(() => {
        if (!mountedRef.current || !isHoldingRef.current) return;
        setElapsedSec(Math.floor((Date.now() - holdStartedAtRef.current) / 1000));
      }, 250);
    } catch {
      recognitionRef.current = null;
      isHoldingRef.current = false;
      activePointerIdRef.current = null;
      clearElapsedTimer();
      setPhase("idle");
      onListeningChangeRef.current?.(false);
      setVoiceError(
        t(
          "تعذر بدء التسجيل الصوتي. أعد المحاولة بعد لحظة.",
          "Failed to start voice capture. Please try again in a moment.",
        ),
      );
    }
  }, [clearElapsedTimer, clearFinalizeTimer, commitPendingSession, disabled, t]);

  useEffect(() => {
    mountedRef.current = true;
    const handleBlur = () => endHoldSession();
    window.addEventListener("blur", handleBlur);
    return () => {
      mountedRef.current = false;
      isHoldingRef.current = false;
      window.removeEventListener("blur", handleBlur);
      clearFinalizeTimer();
      clearElapsedTimer();
      const instance = recognitionRef.current;
      recognitionRef.current = null;
      if (instance) {
        instance.onresult = null;
        instance.onerror = null;
        instance.onend = null;
        try {
          instance.abort();
        } catch {
          // Ignore abort errors during unmount.
        }
      }
    };
  }, [clearElapsedTimer, clearFinalizeTimer, endHoldSession]);

  useEffect(() => {
    if (!disabled || !isHoldingRef.current) return;
    isHoldingRef.current = false;
    const instance = recognitionRef.current;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore if already stopped.
      }
    }
  }, [disabled]);

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || phase !== "idle") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some older browsers ignore pointer capture.
    }
    beginHoldSession();
  };

  const handlePointerRelease = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== null && event.pointerId !== activePointerIdRef.current) {
      return;
    }
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors.
    }
    endHoldSession();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    if (event.repeat || disabled || phase !== "idle") return;
    event.preventDefault();
    beginHoldSession();
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    endHoldSession();
  };

  const hasText = currentText.trim().length > 0;
  const isListening = phase === "listening";
  const isFinalizing = phase === "finalizing";

  if (!isMounted) {
    return (
      <div className="mt-4 h-44 rounded-2xl border border-gray-200 bg-gray-50/70 dark:border-gray-700 dark:bg-gray-800/50" />
    );
  }

  if (!isSupported) {
    return (
      <div className="mt-4 space-y-2.5">
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <p>
            {t(
              "المتصفح الحالي لا يدعم التسميع الصوتي المباشر. استخدم Chrome أو Edge أو Safari، أو اكتب إجابتك مؤقتًا أدناه.",
              "Your browser does not support live voice input. Try Chrome, Edge, or Safari, or type your answer below.",
            )}
          </p>
        </div>
        <textarea
          id="matn-voice-fallback"
          value={currentText}
          onChange={(event) => onTranscript(event.target.value)}
          rows={4}
          disabled={disabled}
          placeholder={t("اكتب إجابتك هنا...", "Type your answer here...")}
          className="w-full rounded-xl border border-gray-300 bg-gray-50 p-3 text-base leading-8 text-gray-900 placeholder:text-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
        />
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-col items-center rounded-2xl border border-gray-200 bg-gray-50/70 px-4 py-6 text-center dark:border-gray-700 dark:bg-gray-800/50">
        <div className="relative flex items-center justify-center">
          {isListening && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute h-28 w-28 rounded-full bg-red-500/20 animate-ping"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute h-24 w-24 rounded-full ring-4 ring-red-400/50 animate-pulse"
              />
            </>
          )}
          <button
            type="button"
            disabled={disabled || isFinalizing}
            aria-pressed={isListening}
            aria-label={t("اضغط مطولًا للتسميع بالصوت", "Press and hold to recite by voice")}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onLostPointerCapture={handlePointerRelease}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}
            className={`relative z-10 flex h-24 w-24 touch-none select-none items-center justify-center rounded-full shadow-lg transition-transform duration-150 focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50 ${
              isListening
                ? "scale-105 bg-red-600 text-white shadow-red-500/35 focus:ring-red-400/40"
                : isFinalizing
                  ? "bg-amber-500 text-white shadow-amber-500/30 focus:ring-amber-400/40"
                  : "bg-emerald-600 text-white shadow-emerald-500/30 hover:bg-emerald-700 active:scale-105 focus:ring-emerald-400/40"
            }`}
          >
            <Mic size={36} className={isListening ? "animate-pulse" : ""} />
          </button>
        </div>

        <p
          aria-live="polite"
          className={`mt-4 text-sm font-medium ${
            isListening
              ? "text-red-700 dark:text-red-300"
              : isFinalizing
                ? "text-amber-700 dark:text-amber-300"
                : "text-gray-700 dark:text-gray-300"
          }`}
        >
          {isListening ? (
            <>
              {t("جارٍ الاستماع... ارفع إصبعك عند الانتهاء", "Listening... release when finished")}
              <span dir="ltr" className="ms-2 inline-block tabular-nums font-bold">
                {formatDuration(elapsedSec)}
              </span>
            </>
          ) : isFinalizing ? (
            t("جارٍ تثبيت النص...", "Finalizing transcript...")
          ) : hasText ? (
            t(
              "اضغط مطولًا لإكمال التسميع، أو اضغط «تحقق من الإجابة»",
              "Hold again to continue reciting, or tap Check Answer",
            )
          ) : (
            t(
              "اضغط مطولًا على الميكروفون للتسميع، وارفع إصبعك عند الانتهاء",
              "Press and hold the microphone to recite, and release when finished",
            )
          )}
        </p>

        {shortTapHint && phase === "idle" && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <AlertCircle size={13} className="shrink-0" />
            {t(
              "أبقِ إصبعك مضغوطًا طوال التسميع ثم ارفعه بعد إنهاء الكلام.",
              "Keep holding throughout your recitation, then release after speaking.",
            )}
          </p>
        )}

        {voiceError && (
          <p
            role="alert"
            className="mt-2 flex items-center justify-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-300"
          >
            <AlertCircle size={15} className="shrink-0" />
            {voiceError}
          </p>
        )}
      </div>

      {(hasText || interimText.length > 0) && (
        <div className="rounded-xl border border-gray-200 bg-white p-3.5 dark:border-gray-700 dark:bg-gray-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-gray-600 dark:text-gray-400">
              {t("النص المُسمّع", "Recited transcript")}
            </span>
            {!disabled && phase === "idle" && hasText && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualEdit((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-700 dark:text-gray-300 dark:hover:border-emerald-700 dark:hover:text-emerald-300"
                >
                  <Pencil size={12} />
                  {manualEdit
                    ? t("إنهاء التعديل", "Done editing")
                    : t("تعديل يدوي", "Edit text")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTranscript("");
                    setInterimText("");
                    setVoiceError(null);
                    setShortTapHint(false);
                    setManualEdit(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/70 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <RotateCcw size={12} />
                  {t("مسح وإعادة", "Clear")}
                </button>
              </div>
            )}
          </div>

          {manualEdit && !disabled && phase === "idle" ? (
            <textarea
              id="matn-voice-edit"
              value={currentText}
              onChange={(event) => onTranscript(event.target.value)}
              rows={4}
              className="mt-2 w-full rounded-xl border border-emerald-300 bg-gray-50 p-3 text-base leading-8 text-gray-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 dark:border-emerald-800 dark:bg-gray-800 dark:text-gray-100"
            />
          ) : (
            <p className="mt-2 min-h-[2.5rem] whitespace-pre-wrap text-base leading-8 text-gray-900 dark:text-gray-100">
              {currentText}
              {interimText && (
                <span className="ms-1 text-gray-500 italic dark:text-gray-400">
                  {interimText}
                </span>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}