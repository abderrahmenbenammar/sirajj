"use client";
import { autoPromptMicrophoneIfNeeded } from "@/lib/mic-permission";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertCircle, Mic, Square } from "lucide-react";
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

interface VoiceRecitationControlProps {
  currentText: string;
  disabled?: boolean;
  onTranscript: (nextText: string) => void;
  onListeningChange?: (listening: boolean) => void;
}

export default function VoiceRecitationControl({
  currentText,
  disabled = false,
  onTranscript,
  onListeningChange,
}: VoiceRecitationControlProps) {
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
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wantListeningRef = useRef(false);
  const mountedRef = useRef(false);
  const baseTextRef = useRef("");
  const onTranscriptRef = useRef(onTranscript);
  const onListeningChangeRef = useRef(onListeningChange);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onListeningChangeRef.current = onListeningChange;
  }, [onListeningChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      wantListeningRef.current = false;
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
  }, []);

  useEffect(() => {
    if (!disabled) return;
    wantListeningRef.current = false;
    const instance = recognitionRef.current;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore if already stopped.
      }
    }
  }, [disabled]);

  const stopListening = useCallback(() => {
    wantListeningRef.current = false;
    const instance = recognitionRef.current;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore if already stopped.
      }
    }
  }, []);

  const startListening = useCallback(() => {
    if (disabled || recognitionRef.current) return;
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
    setInterimText("");
    baseTextRef.current = currentText.trimEnd();

    const recognition = new SpeechCtor();
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      if (!mountedRef.current) return;
      const { finalText, interimText: nextInterim } = buildSessionTranscript(event.results);
      setInterimText(nextInterim);
      if (finalText.length > 0) {
        onTranscriptRef.current(appendSegment(baseTextRef.current, finalText));
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (!mountedRef.current) return;
      wantListeningRef.current = false;
      if (event.error === "aborted") return;

      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError(
          t(
            "تم رفض إذن الميكروفون. فعّله من إعدادات Chrome ← إعدادات المواقع الإلكترونية ← الميكروفون لموقع syraj.me.",
            "Microphone permission denied. Allow it from your browser site settings.",
          ),
        );
      } else if (event.error === "no-speech") {
        setVoiceError(
          t(
            "لم يُلتقط أي صوت. تأكد من الميكروفون وحاول مجددًا.",
            "No speech detected. Check your microphone and try again.",
          ),
        );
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
      wantListeningRef.current = false;
      if (!mountedRef.current) return;
      setIsListening(false);
      setInterimText("");
      onListeningChangeRef.current?.(false);
    };

    recognitionRef.current = recognition;
    wantListeningRef.current = true;
    try {
      recognition.start();
      setIsListening(true);
      onListeningChangeRef.current?.(true);
    } catch {
      recognitionRef.current = null;
      wantListeningRef.current = false;
      setIsListening(false);
      onListeningChangeRef.current?.(false);
      setVoiceError(
        t(
          "تعذر بدء التسجيل الصوتي. أعد المحاولة بعد لحظة.",
          "Failed to start voice capture. Please try again in a moment.",
        ),
      );
    }
  }, [currentText, disabled, t]);

  if (!isMounted) {
    return null;
  }

  if (!isSupported) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
        <AlertCircle size={13} className="shrink-0" />
        {t("الإملاء الصوتي غير مدعوم بهذا المتصفح", "Voice input unsupported in this browser")}
      </span>
    );
  }

  const hasText = currentText.trim().length > 0;

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={isListening}
        onClick={isListening ? stopListening : startListening}
        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          isListening
            ? "border border-red-300 bg-red-600 text-white shadow-sm hover:bg-red-700 dark:border-red-700"
            : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
        }`}
      >
        {isListening ? (
          <>
            <span className="h-2 w-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
            <Square size={13} className="shrink-0 fill-current" />
            {t("إيقاف التسميع", "Stop")}
          </>
        ) : (
          <>
            <Mic size={15} className="shrink-0" />
            {hasText
              ? t("متابعة بالصوت", "Continue by voice")
              : t("سمّع بالصوت", "Recite by voice")}
          </>
        )}
      </button>

      {isListening && (
        <div
          aria-live="polite"
          className="basis-full rounded-xl border border-red-200/80 bg-red-50/70 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          <p className="flex items-center gap-2 font-medium">
            <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
            {interimText
              ? t("جارٍ الالتقاط:", "Hearing:")
              : t("جارٍ الاستماع... تحدّث الآن ثم اضغط «إيقاف التسميع» لمراجعة النص.", "Listening... speak now, then tap Stop to review.")}
          </p>
          {interimText && (
            <p className="mt-1 leading-7 text-gray-800 dark:text-gray-100">{interimText}</p>
          )}
        </div>
      )}

      {voiceError && (
        <p
          role="alert"
          className="basis-full flex items-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-300"
        >
          <AlertCircle size={15} className="shrink-0" />
          {voiceError}
        </p>
      )}
    </>
  );
}