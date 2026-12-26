"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, SyntheticEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  GripVertical,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
  Shield,
  Sparkles,
  TrendingDown,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import { normalizeArabicText } from "@/lib/text-normalization";
import type { GradeMatnResult } from "@/app/api/grade-matn/route";
import {
  type MatnQuestionMode,
  type QuizProgressDTO,
  type StreakDTO,
  selectAdaptiveMode,
} from "@/lib/matn-srs";
import { isMatnSfxMuted, playMatnSfx, setMatnSfxMuted } from "@/lib/matn-feedback-sound";
import VoiceRecitationControl from "@/components/matn/VoiceRecitationControl";
import HoldToReciteControl from "@/components/matn/HoldToReciteControl";

export interface MatnQuizQuestion {
  id?: string;
  matnId?: string;
  matnTitle?: string;
  isSurprise?: boolean;
  question: string;
  correctAnswer: string;
  type?: string | null;
  options?: unknown;
}

export type NextStageDestination = {
  href: string;
  label: string;
};

const QUESTION_TYPES: readonly string[] = ["write", "reorder", "fill_blank", "mcq", "voice"];

const MAX_REORDER_CHUNKS = 9;

function buildReorderChunks(words: string[], maxChunks = MAX_REORDER_CHUNKS): string[] {
  if (words.length <= maxChunks || maxChunks <= 1) {
    return words;
  }
  const baseSize = Math.floor(words.length / maxChunks);
  const remainder = words.length % maxChunks;
  const chunks: string[] = [];
  let cursor = 0;
  for (let i = 0; i < maxChunks; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    chunks.push(words.slice(cursor, cursor + size).join(" "));
    cursor += size;
  }
  return chunks;
}
const OPTION_LETTERS = ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح"];
const MAX_BLANKS = 3;
const MAX_REQUEUES_PER_ITEM = 2;
const DEFAULT_PASS_THRESHOLD = 85;

const BLANK_STOPWORDS = new Set([
  "الذي", "التي", "الذين", "غير", "بعد", "عند", "بين", "لها", "له", "فيها",
  "منه", "منها", "الا", "او", "ثم", "بل", "قد", "مع", "الان",
]);

function getQuestionType(question: MatnQuizQuestion): MatnQuestionMode {
  return typeof question.type === "string" && QUESTION_TYPES.includes(question.type)
    ? (question.type as MatnQuestionMode)
    : "write";
}

function hashSeed(text: string, salt: number): number {
  let h = salt >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function shuffleWithSeed(items: number[], seed: number): number[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function computeBlankIndices(words: string[]): number[] {
  if (words.length === 0) return [];
  if (words.length === 1) return [0];

  const eligible = words
    .map((word, index) => ({ word, index }))
    .filter(({ word }) => word.length >= 4 && !BLANK_STOPWORDS.has(word))
    .map(({ index }) => index);

  const pool = eligible.length > 0 ? eligible : [Math.floor(words.length / 2)];
  const count = Math.min(MAX_BLANKS, pool.length);
  if (count === pool.length) return pool;

  const chosen = new Set<number>();
  const step = (pool.length - 1) / (count - 1);
  for (let k = 0; k < count; k += 1) chosen.add(pool[Math.round(k * step)]);
  return [...chosen].sort((a, b) => a - b);
}

function getModeLabel(mode: MatnQuestionMode, t: (ar: string, en: string) => string): string {
  if (mode === "write") return t("كتابة حرة", "Free write");
  if (mode === "reorder") return t("ترتيب كلمات", "Word order");
  if (mode === "fill_blank") return t("ملء فراغات", "Fill blanks");
  if (mode === "mcq") return t("اختيار متعدد", "Multiple choice");
  return t("تسميع صوتي", "Voice recite");
}

interface MatnQuizFormProps {
  title?: string;
  stageLabel?: string;
  questions: MatnQuizQuestion[];
  initialProgress?: Record<string, QuizProgressDTO>;
  initialStreak?: StreakDTO | null;
  nextDestination?: NextStageDestination | null;
  backHref?: string;
  isAdminPreview?: boolean;
  lessonMatnId?: string;
  lessonIndex?: number;
  strictLessonMode?: boolean;
  isTrophyLesson?: boolean;
  passThreshold?: number;
  adaptiveInLessons?: boolean;
  requireSessionPass?: boolean;
}

type AnswerRecord = {
  text: string;
  score: number;
  feedback: string;
  isPassed: boolean;
  xpEarned?: number;
};

type QuizState = "active" | "completed";
type ReviewSaveMeta = {
  xpEarned: number | null;
  freezeUsedToday: boolean;
};

export default function MatnQuizForm({
  title,
  stageLabel,
  questions,
  initialProgress,
  initialStreak,
  nextDestination = null,
  backHref = "/dashboard/mutoon",
  isAdminPreview = false,
  lessonMatnId,
  lessonIndex,
  strictLessonMode = false,
  isTrophyLesson = false,
  passThreshold = DEFAULT_PASS_THRESHOLD,
  adaptiveInLessons = false,
  requireSessionPass = true,
}: MatnQuizFormProps) {
  const { t } = useLang();
  const router = useRouter();
  const totalQuestions = questions.length;

  const [progressMap, setProgressMap] = useState<Record<string, QuizProgressDTO>>(
    () => initialProgress ?? {},
  );
  const [streak, setStreak] = useState<StreakDTO | null>(() => initialStreak ?? null);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(true);

  const initialIndices = useMemo(() => questions.map((_, i) => i), [questions]);
  const [quizState, setQuizState] = useState<QuizState>("active");
  const [sessionUniqueIndices, setSessionUniqueIndices] = useState<number[]>(initialIndices);
  const [queue, setQueue] = useState<number[]>(initialIndices);
  const [currentPos, setCurrentPos] = useState(0);
  const [retryCounts, setRetryCounts] = useState<Record<number, number>>({});
  const [passedMap, setPassedMap] = useState<Record<number, boolean>>({});
  const [firstTryMap, setFirstTryMap] = useState<Record<number, boolean>>({});
  const [userAnswers, setUserAnswers] = useState<Record<number, AnswerRecord>>({});
  const [queuedThisTurn, setQueuedThisTurn] = useState(false);

  const [studentAnswer, setStudentAnswer] = useState("");
  const [reorderPicks, setReorderPicks] = useState<number[]>([]);
  const [blankValues, setBlankValues] = useState<string[]>([]);
  const [mcqChoice, setMcqChoice] = useState<string | null>(null);
  const [hintLevel, setHintLevel] = useState(0);

  const [result, setResult] = useState<GradeMatnResult | null>(null);
  const [reviewMeta, setReviewMeta] = useState<ReviewSaveMeta>({
    xpEarned: null,
    freezeUsedToday: false,
  });
  const [pendingSaves, setPendingSaves] = useState(0);
  const [isGrading, setIsGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState(false);

  const [combo, setCombo] = useState(0);
  const [sessionXp, setSessionXp] = useState(0);
  const [xpPopKey, setXpPopKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [lessonSaveState, setLessonSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lessonSaveError, setLessonSaveError] = useState<string | null>(null);
  const [lessonBonusXp, setLessonBonusXp] = useState(0);
  const [lessonRetryNonce, setLessonRetryNonce] = useState(0);

  const gradingRef = useRef(false);
  const mountedRef = useRef(true);
  const lessonSavedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    setSfxMuted(isMatnSfxMuted());
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (quizState !== "active") return;
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    textareaRef.current?.focus({ preventScroll: true });
    if (questions[queue[currentPos] ?? 0]?.isSurprise) {
      playMatnSfx("surprise");
    }
  }, [quizState, currentPos, queue, questions]);

  useEffect(() => {
    if (quizState === "active") {
      lessonSavedRef.current = false;
      setLessonSaveState("idle");
      setLessonSaveError(null);
      setLessonBonusXp(0);
      return;
    }
    if (
      quizState === "completed" &&
      pendingSaves === 0 &&
      (!strictLessonMode || lessonSaveState === "saved")
    ) {
      router.refresh();
    }
  }, [quizState, pendingSaves, strictLessonMode, lessonSaveState, router]);

  const toggleSfx = useCallback(() => {
    setSfxMuted((prev) => {
      const next = !prev;
      setMatnSfxMuted(next);
      return next;
    });
  }, []);

  const currentIndex = queue[currentPos] ?? 0;
  const current = questions[currentIndex] ?? questions[0];

  const baseProgress = current?.id ? progressMap[current.id] : undefined;
  const baseType = current ? getQuestionType(current) : "write";
  const answerWords = useMemo(
    () => (current ? current.correctAnswer.split(/\s+/).filter(Boolean) : []),
    [current],
  );

  const optionPool = useMemo(() => {
    if (!current || baseType !== "mcq") return [] as string[];
    const pool: string[] = [];
    const pushOption = (value: string) => {
      const trimmed = value.trim();
      if (trimmed.length > 0 && !pool.includes(trimmed)) pool.push(trimmed);
    };
    pushOption(current.correctAnswer);
    if (Array.isArray(current.options)) {
      for (const opt of current.options) if (typeof opt === "string") pushOption(opt);
    }
    if (pool.length < 4) {
      questions.forEach((q, idx) => {
        if (idx !== currentIndex && pool.length < 4) pushOption(q.correctAnswer);
      });
    }
    return pool;
  }, [baseType, current, currentIndex, questions]);

  const normalizedBaseType: MatnQuestionMode =
    baseType === "mcq" && optionPool.length < 2 ? "write" : baseType;

  const isReinforcementTurn = currentPos >= sessionUniqueIndices.length;

  const activeType: MatnQuestionMode = useMemo(() => {
    if (!current) return "write";
    if (isReinforcementTurn && normalizedBaseType === "write" && answerWords.length >= 2) {
      return "fill_blank";
    }
    if (strictLessonMode && !adaptiveInLessons) {
      return normalizedBaseType;
    }
    return selectAdaptiveMode(
      normalizedBaseType,
      baseProgress,
      answerWords.length,
      adaptiveEnabled,
    );
  }, [
    adaptiveEnabled,
    answerWords.length,
    baseProgress,
    current,
    isReinforcementTurn,
    normalizedBaseType,
    strictLessonMode,
    adaptiveInLessons,
  ]);

  const adaptiveShift =
    activeType === normalizedBaseType
      ? null
      : isReinforcementTurn ||
          (baseProgress && baseProgress.masteryLevel === 0 && baseProgress.lapses >= 2)
        ? "scaffold"
        : "upgrade";

  const reorderChunks = useMemo(
    () => buildReorderChunks(answerWords, MAX_REORDER_CHUNKS),
    [answerWords],
  );

  const isChunkedReorder = reorderChunks.length < answerWords.length;

  const scrambleOrder = useMemo(() => {
    if (!current || reorderChunks.length === 0) return [] as number[];
    const shuffled = shuffleWithSeed(
      reorderChunks.map((_, index) => index),
      hashSeed(current.correctAnswer, currentIndex + 1),
    );
    if (shuffled.length > 1 && shuffled.every((idx, pos) => idx === pos)) {
      return [...shuffled.slice(1), shuffled[0]];
    }
    return shuffled;
  }, [reorderChunks, current, currentIndex]);

  const blankIndices = useMemo(
    () => (activeType === "fill_blank" ? computeBlankIndices(answerWords) : []),
    [activeType, answerWords],
  );

  const blankPosition = useMemo(
    () => new Map<number, number>(blankIndices.map((index, position) => [index, position])),
    [blankIndices],
  );

  const displayOptions = useMemo(() => {
    if (!current || activeType !== "mcq") return [] as string[];
    return shuffleWithSeed(
      optionPool.map((_, index) => index),
      hashSeed(current.correctAnswer, 7),
    ).map((index) => optionPool[index]);
  }, [activeType, current, optionPool]);

  const hintText = useMemo(() => {
    if (hintLevel <= 0 || !current || activeType === "mcq" || answerWords.length === 0) {
      return null;
    }
    if (activeType === "reorder" && reorderChunks.length > 0) {
      let targetPos = reorderPicks.length;
      for (let i = 0; i < reorderPicks.length; i += 1) {
        if (reorderChunks[reorderPicks[i]] !== reorderChunks[i]) {
          targetPos = i;
          break;
        }
      }
      const chunk = reorderChunks[Math.min(targetPos, reorderChunks.length - 1)];
      if (isChunkedReorder) {
        const firstWord = chunk.split(/\s+/)[0] ?? chunk;
        return hintLevel === 1
          ? t(
              `تلميح: القطعة رقم ${targetPos + 1} تبدأ بـ «${firstWord}»`,
              `Hint: Chunk #${targetPos + 1} starts with "${firstWord}"`,
            )
          : t(
              `تلميح: القطعة رقم ${targetPos + 1} هي «${chunk}»`,
              `Hint: Chunk #${targetPos + 1} is "${chunk}"`,
            );
      }
      return hintLevel === 1
        ? t(
            `تلميح: الكلمة رقم ${targetPos + 1} تبدأ بـ «${chunk.slice(0, 2)}»`,
            `Hint: Word #${targetPos + 1} starts with "${chunk.slice(0, 2)}"`,
          )
        : t(
            `تلميح: الكلمة رقم ${targetPos + 1} هي «${chunk}»`,
            `Hint: Word #${targetPos + 1} is "${chunk}"`,
          );
    }
    if (activeType === "fill_blank" && blankIndices.length > 0) {
      const nextEmptyPos = blankIndices.findIndex(
        (_, pos) => (blankValues[pos] ?? "").trim().length === 0,
      );
      const pos = nextEmptyPos >= 0 ? nextEmptyPos : 0;
      const targetWord = answerWords[blankIndices[pos]] ?? answerWords[0];
      return hintLevel === 1
        ? t(
            `تلميح: الفراغ رقم ${pos + 1} يبدأ بـ «${targetWord.slice(0, 2)}» (${targetWord.length} أحرف)`,
            `Hint: Blank #${pos + 1} starts with "${targetWord.slice(0, 2)}" (${targetWord.length} chars)`,
          )
        : t(
            `تلميح: الفراغ رقم ${pos + 1} هو «${targetWord}»`,
            `Hint: Blank #${pos + 1} is "${targetWord}"`,
          );
    }
    const revealCount = Math.min(answerWords.length, hintLevel === 1 ? 2 : Math.min(4, hintLevel + 1));
    return t(
      `تلميح: يبدأ المقطع بـ «${answerWords.slice(0, revealCount).join(" ")}...»`,
      `Hint: Starts with "${answerWords.slice(0, revealCount).join(" ")}..."`,
    );
  }, [activeType, answerWords, blankIndices, blankValues, current, hintLevel, isChunkedReorder, reorderChunks, reorderPicks, t]);

  if (totalQuestions === 0 || !current) {
    return (
      <div
        dir="rtl"
        className="w-full max-w-2xl rounded-2xl border border-gray-200/80 bg-white p-6 text-center shadow-sm dark:border-gray-800 dark:bg-gray-900"
      >
        <p className="font-bold text-gray-900 dark:text-white">
          {t("لا توجد أسئلة بعد", "No questions yet")}
        </p>
      </div>
    );
  }

  const isGraded = result !== null;
  const isLast = currentPos >= queue.length - 1;
  const sessionUniqueCount = Math.max(1, sessionUniqueIndices.length);
  const masteredInSessionCount = sessionUniqueIndices.filter((i) => passedMap[i]).length;
  const progressPercent =
    quizState === "completed"
      ? 100
      : Math.min(100, (masteredInSessionCount / sessionUniqueCount) * 100);

  const resetInputs = () => {
    setStudentAnswer("");
    setReorderPicks([]);
    setBlankValues([]);
    setMcqChoice(null);
    setHintLevel(0);
    setResult(null);
    setError(null);
    setQueuedThisTurn(false);
    setIsVoiceListening(false);
    setReviewMeta({ xpEarned: null, freezeUsedToday: false });
  };

  const restartTest = () => {
    const fresh = questions.map((_, i) => i);
    setSessionUniqueIndices(fresh);
    setQueue(fresh);
    setCurrentPos(0);
    setRetryCounts({});
    setPassedMap({});
    setFirstTryMap({});
    setUserAnswers({});
    setCombo(0);
    setSessionXp(0);
    resetInputs();
    setIsGrading(false);
    setQuizState("active");
    playMatnSfx("tap");
  };

  const getSubmittedText = (): string => {
    if (activeType === "reorder") {
      return reorderPicks.map((index) => reorderChunks[index]).filter(Boolean).join(" ");
    }
    if (activeType === "fill_blank") {
      let position = 0;
      return answerWords
        .map((word, index) => {
          if (!blankPosition.has(index)) return word;
          const value = blankValues[position] ?? "";
          position += 1;
          return value.trim();
        })
        .join(" ");
    }
    if (activeType === "mcq") return (mcqChoice ?? "").trim();
    return studentAnswer.trim();
  };

  const canSubmit =
    activeType === "reorder"
      ? reorderChunks.length > 0 && reorderPicks.length === reorderChunks.length
      : activeType === "fill_blank"
        ? blankIndices.length > 0 &&
          blankIndices.every((_, position) => (blankValues[position] ?? "").trim().length > 0)
        : activeType === "mcq"
          ? (mcqChoice ?? "").trim().length > 0
          : studentAnswer.trim().length > 0;

  const persistReview = (
    questionObj: MatnQuizQuestion,
    qIndex: number,
    score: number,
    isRetry: boolean,
    nextCombo: number,
    hintsUsed: number,
  ) => {
    if (!questionObj.id) return;
    setPendingSaves((c) => c + 1);
    setReviewMeta({ xpEarned: null, freezeUsedToday: false });
    void (async () => {
      try {
        const res = await fetch("/api/matn/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quizId: questionObj.id,
            score,
            hintsUsed,
            isRetryInSession: isRetry,
            comboCount: nextCombo,
          }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (!res.ok || !data?.ok) return;

        const xp = typeof data.xpEarned === "number" ? data.xpEarned : 0;
        const freezeUsed = Boolean(data.streak?.freezeUsedToday);

        setSessionXp((prev) => prev + xp);
        setXpPopKey((prev) => prev + 1);
        if (data.progress?.quizId) {
          setProgressMap((prev) => ({
            ...prev,
            [data.progress.quizId]: data.progress as QuizProgressDTO,
          }));
        }
        if (data.streak) {
          setStreak(data.streak as StreakDTO);
        }
        setUserAnswers((prev) => {
          const existing = prev[qIndex];
          if (!existing) return prev;
          return {
            ...prev,
            [qIndex]: { ...existing, xpEarned: (existing.xpEarned ?? 0) + xp },
          };
        });
        setReviewMeta({ xpEarned: xp, freezeUsedToday: freezeUsed });
      } finally {
        if (mountedRef.current) {
          setPendingSaves((c) => Math.max(0, c - 1));
        }
      }
    })();
  };

  const finalizeGradedResult = (text: string, graded: GradeMatnResult) => {
    const score = Math.min(100, Math.max(0, Math.round(graded.score)));
    const isPassed = score >= passThreshold;
    const nextCombo = isPassed ? combo + 1 : 0;
    const alreadyFailedCount = retryCounts[currentIndex] ?? 0;

    setCombo(nextCombo);
    setFirstTryMap((prev) =>
      currentIndex in prev ? prev : { ...prev, [currentIndex]: isPassed },
    );
    setUserAnswers((prev) => ({
      ...prev,
      [currentIndex]: { text, score, feedback: graded.feedback, isPassed },
    }));

    if (isPassed) {
      setPassedMap((prev) => ({ ...prev, [currentIndex]: true }));
      setQueuedThisTurn(false);
      playMatnSfx("correct");
    } else {
      playMatnSfx("wrong");
      if (alreadyFailedCount < MAX_REQUEUES_PER_ITEM) {
        setRetryCounts((prev) => ({ ...prev, [currentIndex]: alreadyFailedCount + 1 }));
        setQueue((prev) => [...prev, currentIndex]);
        setQueuedThisTurn(true);
      } else {
        setQueuedThisTurn(false);
      }
    }

    setResult({ ...graded, score, isPassed });
    persistReview(current, currentIndex, score, isReinforcementTurn, nextCombo, hintLevel);
  };

  const checkAnswer = () => {
    const text = getSubmittedText();
    if (text.length === 0 || isGrading || isGraded || isVoiceListening || gradingRef.current) return;

    if (activeType === "mcq") {
      if (normalizeArabicText(text) === normalizeArabicText(current.correctAnswer)) {
        finalizeGradedResult(text, {
          isPassed: true,
          score: 100,
          feedback: t(
            "ممتاز! اختيار صحيح تمامًا — تصحيح فوري",
            "Perfect! Exact choice — instant check",
          ),
        });
      } else {
        finalizeGradedResult(text, {
          isPassed: false,
          score: 0,
          feedback: t(
            "اختيار غير مطابق للمتن الصحيح، راجع العبارة وأعد المحاولة.",
            "Does not match the correct passage — review and try again.",
          ),
        });
      }
      return;
    }

    if (activeType === "reorder") {
      const corChunks = reorderChunks.map((chunk) => normalizeArabicText(chunk));
      const stuChunks = reorderPicks.map((idx) => normalizeArabicText(reorderChunks[idx] ?? ""));
      if (corChunks.length > 0 && stuChunks.length === corChunks.length) {
        const exactPositions = corChunks.filter((chunk, i) => stuChunks[i] === chunk).length;
        const pct = Math.round((exactPositions / corChunks.length) * 100);
        const passedOrder = pct >= passThreshold;
        finalizeGradedResult(text, {
          isPassed: passedOrder,
          score: pct,
          feedback: passedOrder
            ? pct === 100
              ? isChunkedReorder
                ? t("ممتاز! ترتيب القطع صحيح تمامًا.", "Perfect! Exact chunk order.")
                : t("ممتاز! ترتيب الكلمات صحيح تمامًا.", "Perfect! Exact word order.")
              : t("ترتيب متقن قريب جدًا من النص الصحيح.", "Great ordering, very close to exact.")
            : isChunkedReorder
              ? t(
                  "الترتيب يحتاج مراجعة، انتبه لتسلسل قطع المتن ثم أعد المحاولة.",
                  "Chunk order needs review — check the sequence and try again.",
                )
              : t(
                  "الترتيب يحتاج مراجعة، انتبه لتسلسل كلمات المتن ثم أعد المحاولة.",
                  "Word order needs review — check the sequence and try again.",
                ),
        });
        return;
      }
    }

    if (
      activeType !== "write" &&
      normalizeArabicText(text) === normalizeArabicText(current.correctAnswer)
    ) {
      const feedback = t(
        "ممتاز! إجابة صحيحة تمامًا — تصحيح فوري",
        "Perfect! Exact match — instant check",
      );
      finalizeGradedResult(text, { isPassed: true, score: 100, feedback });
      return;
    }

    gradingRef.current = true;
    setIsGrading(true);
    setError(null);

    void (async () => {
      try {
        const res = await fetch("/api/grade-matn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentAnswer: text, correctAnswer: current.correctAnswer }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setError(
            typeof data?.details === "string"
              ? `${typeof data?.error === "string" ? data.error : t("تعذر التصحيح حاليًا", "Grading failed")}: ${data.details}`
              : typeof data?.error === "string"
                ? data.error
                : t("تعذر التصحيح حاليًا، حاول مجددًا", "Grading failed, try again"),
          );
          return;
        }
        finalizeGradedResult(text, data as GradeMatnResult);
      } catch {
        setError(
          t(
            "تعذر الاتصال بخدمة التصحيح الذكية، حاول مجددًا",
            "Could not reach the smart grading service, try again",
          ),
        );
      } finally {
        gradingRef.current = false;
        setIsGrading(false);
      }
    })();
  };

  const goNext = () => {
    if (isLast) {
      setQuizState("completed");
      playMatnSfx("complete");
      return;
    }
    setCurrentPos((prev) => prev + 1);
    resetInputs();
  };

  const primaryAction = (event?: SyntheticEvent) => {
    event?.preventDefault();
    if (isGraded) goNext();
    else checkAnswer();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      if (quizState === "active") primaryAction();
    }
  };

  const stageQuestionsIndices = sessionUniqueIndices.filter((idx) => !questions[idx]?.isSurprise);
  const allStageQuestionsPassed =
    stageQuestionsIndices.length > 0 &&
    stageQuestionsIndices.every((idx) => {
      if (strictLessonMode && requireSessionPass) {
        return Boolean(passedMap[idx]);
      }
      const q = questions[idx];
      const qBest = q?.id ? progressMap[q.id]?.bestScore ?? 0 : 0;
      return Boolean(passedMap[idx] || qBest >= passThreshold);
    });
  const canJumpNext = allStageQuestionsPassed || isAdminPreview;
  const stageLessonScore =
    stageQuestionsIndices.length > 0
      ? Math.round(
          stageQuestionsIndices.reduce((sum, idx) => sum + (userAnswers[idx]?.score ?? 0), 0) /
            stageQuestionsIndices.length,
        )
      : 0;
  const overallScore =
    sessionUniqueIndices.length > 0
      ? Math.round(
          sessionUniqueIndices.reduce((sum, idx) => sum + (userAnswers[idx]?.score ?? 0), 0) /
            sessionUniqueIndices.length,
        )
      : 0;

  useEffect(() => {
    if (
      !strictLessonMode ||
      quizState !== "completed" ||
      pendingSaves > 0 ||
      !allStageQuestionsPassed ||
      !lessonMatnId ||
      typeof lessonIndex !== "number" ||
      lessonSavedRef.current
    ) {
      return;
    }

    lessonSavedRef.current = true;
    setLessonSaveState("saving");
    setLessonSaveError(null);

    void (async () => {
      try {
        const res = await fetch("/api/matn/lesson-complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matnId: lessonMatnId,
            lessonIndex,
            score: Math.max(passThreshold, stageLessonScore),
            passedAllQuestions: true,
          }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (!res.ok || !data?.ok) {
          setLessonSaveState("error");
          setLessonSaveError(
            typeof data?.error === "string"
              ? data.error
              : "تعذر حفظ إتمام الدرس وفتح الدرس التالي",
          );
          return;
        }
        const bonus = typeof data.bonusXp === "number" ? data.bonusXp : 0;
        if (bonus > 0) {
          setLessonBonusXp(bonus);
          setSessionXp((prev) => prev + bonus);
        }
        if (data.streak) {
          setStreak(data.streak as StreakDTO);
        }
        setLessonSaveState("saved");
        router.refresh();
      } catch {
        if (!mountedRef.current) return;
        setLessonSaveState("error");
        setLessonSaveError("تعذر الاتصال بالخادم لحفظ إتمام الدرس");
      }
    })();
  }, [
    allStageQuestionsPassed,
    lessonIndex,
    lessonMatnId,
    lessonRetryNonce,
    pendingSaves,
    quizState,
    router,
    stageLessonScore,
    strictLessonMode,
    passThreshold,
  ]);
  const firstTryCorrectCount = sessionUniqueIndices.filter((idx) => firstTryMap[idx]).length;
  const goalPct = streak
    ? Math.min(100, Math.round((streak.todayXp / Math.max(1, streak.dailyGoalXp)) * 100))
    : 0;

  const cardMotion = {
    initial: { opacity: 0, x: 40, scale: 0.97 },
    animate: { opacity: 1, x: 0, scale: 1 },
    exit: { opacity: 0, x: -40, scale: 0.97 },
    transition: { type: "spring" as const, stiffness: 300, damping: 27 },
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      {/* Live Duolingo Progress Bar & Controls */}
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {streak && (
              <span
                title={t("سلسلة الأيام المتتالية", "Current streak")}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
                  streak.currentStreak > 0
                    ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-300"
                    : "border-gray-200 bg-gray-50 text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
                }`}
              >
                <Flame size={13} className="shrink-0" />
                <span dir="ltr">{streak.currentStreak}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Zap size={13} className="shrink-0" />
              <span dir="ltr">+{sessionXp} XP</span>
            </span>
            {combo >= 2 && quizState === "active" && (
              <motion.span
                key={`combo-${combo}`}
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-bold text-white shadow-sm"
              >
                <Sparkles size={12} />
                {t(`تتابع ×${combo}`, `Combo x${combo}`)}
              </motion.span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAdaptiveEnabled((prev) => !prev)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                adaptiveEnabled
                  ? "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                  : "border-gray-200 bg-white text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
              }`}
            >
              {adaptiveEnabled ? t("تدرّج ذكي: مفعّل", "Adaptive: ON") : t("تدرّج ذكي: متوقف", "Adaptive: OFF")}
            </button>
            <button
              type="button"
              onClick={toggleSfx}
              aria-label={sfxMuted ? t("تشغيل الأصوات", "Unmute sounds") : t("كتم الأصوات", "Mute sounds")}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
            >
              {sfxMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400">
            <span>
              {quizState === "completed"
                ? t("اكتمل اختبار المرحلة", "Stage test complete")
                : stageLabel
                  ? `${stageLabel} · ${masteredInSessionCount}/${sessionUniqueCount}`
                  : t(
                      `أُتقن ${masteredInSessionCount} من ${sessionUniqueCount}`,
                      `Mastered ${masteredInSessionCount} of ${sessionUniqueCount}`,
                    )}
            </span>
            <span dir="ltr">{Math.round(progressPercent)}%</span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progressPercent)}
            aria-label={t("تقدم الاختبار", "Test progress")}
            className="h-3.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800"
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                current.isSurprise && quizState === "active"
                  ? "bg-gradient-to-l from-amber-500 to-orange-400"
                  : "bg-gradient-to-l from-emerald-500 to-teal-400"
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {quizState === "active" && (
          <motion.div
            key={`pos-${currentPos}-q-${currentIndex}`}
            ref={cardRef}
            {...cardMotion}
            onKeyDown={handleKeyDown}
            className={`rounded-3xl border-2 bg-white p-5 shadow-md dark:bg-gray-900 sm:p-6 ${
              current.isSurprise
                ? "border-amber-400/90 shadow-amber-500/10 dark:border-amber-600/80"
                : "border-gray-200/80 dark:border-gray-800"
            }`}
          >
            {/* Surprise Ambush Banner for Previous Matn Questions */}
            {current.isSurprise && (
              <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
                  <Zap size={16} className="fill-white" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">
                    سؤال مباغت من مرحلة سابقة — هل ما زلت تذكره؟
                  </p>
                  {current.matnTitle && (
                    <p className="truncate text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/85">
                      من متن: {current.matnTitle}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-start gap-3">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                  current.isSurprise
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                    : isReinforcementTurn
                      ? "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                }`}
              >
                {currentPos + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-xs font-bold ${
                      current.isSurprise
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {getModeLabel(activeType, t)}
                  </span>
                  {isReinforcementTurn && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
                      <RotateCcw size={11} />
                      {t("إعادة تثبيت", "Reinforcement")}
                    </span>
                  )}
                  {adaptiveShift === "upgrade" && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                      <ArrowUpRight size={11} />
                      {t("ترقية ذكية", "Smart upgrade")}
                    </span>
                  )}
                  {adaptiveShift === "scaffold" && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                      <TrendingDown size={11} />
                      {t("تسهيل مؤقّت", "Scaffold")}
                    </span>
                  )}
                  {activeType === "voice" && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <Mic size={11} className="shrink-0" />
                      {t("جواب صوتي", "Voice")}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-lg font-medium leading-7 text-gray-900 dark:text-white">
                  {current.question}
                </p>
              </div>
            </div>

            {activeType === "write" && (
              <>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="matn-answer"
                    className="text-base font-medium text-gray-700 dark:text-gray-300"
                  >
                    {t("إجابتك", "Your answer")}
                  </label>
                  <VoiceRecitationControl
                    currentText={studentAnswer}
                    disabled={isGrading || isGraded}
                    onTranscript={setStudentAnswer}
                    onListeningChange={setIsVoiceListening}
                  />
                </div>
                <textarea
                  id="matn-answer"
                  ref={textareaRef}
                  value={studentAnswer}
                  onChange={(event) => setStudentAnswer(event.target.value)}
                  rows={5}
                  disabled={isGrading}
                  readOnly={isGraded || isVoiceListening}
                  placeholder={t(
                    "اكتب المتن هنا أو اضغط على زر التسميع الصوتي...",
                    "Type the matn here or tap Recite by voice...",
                  )}
                  className={`mt-2 w-full rounded-xl border bg-gray-50 p-3 text-base leading-8 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 disabled:opacity-60 dark:bg-gray-800 dark:text-gray-100 ${
                    isVoiceListening
                      ? "border-red-400 focus:border-red-500 focus:ring-red-500/20 dark:border-red-700"
                      : "border-gray-300 focus:border-emerald-500 focus:ring-emerald-500/30 dark:border-gray-700"
                  }`}
                />
              </>
            )}

            {activeType === "voice" && (
              <HoldToReciteControl
                currentText={studentAnswer}
                disabled={isGrading || isGraded}
                onTranscript={setStudentAnswer}
                onListeningChange={setIsVoiceListening}
              />
            )}

            {activeType === "reorder" && (
              <div className="mt-4">
                <p className="flex items-center gap-1.5 text-base font-medium text-gray-700 dark:text-gray-300">
                  <GripVertical size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  {isChunkedReorder ? t("رتّب القطع لتكوين المقطع الصحيح", "Arrange the chunks to form the correct passage") : t("رتّب الكلمات لتكوين المقطع الصحيح", "Arrange the words to form the correct passage")}
                </p>
                <div className="mt-2 min-h-[3.5rem] rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/60 p-2.5 dark:border-emerald-800 dark:bg-emerald-950/30">
                  {reorderPicks.length === 0 ? (
                    <p className="p-1 text-base font-medium text-gray-400 dark:text-gray-500">
                      {isChunkedReorder ? t("انقر القطع بالترتيب من اللوحة أدناه", "Tap the chunks in order from the bank below") : t("انقر الكلمات بالترتيب من لوحة الكلمات أدناه", "Tap the words in order from the word bank below")}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {reorderPicks.map((wordIndex, position) => (
                        <button
                          key={`pick-${wordIndex}`}
                          type="button"
                          disabled={isGrading || isGraded}
                          onClick={() => {
                            setReorderPicks((prev) => prev.filter((_, pos) => pos !== position));
                            playMatnSfx("tap");
                          }}
                          className="rounded-lg whitespace-normal text-start leading-snug border border-emerald-500 bg-white px-2.5 py-1 text-base font-medium text-emerald-700 shadow-sm transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-60 dark:border-emerald-700 dark:bg-gray-900 dark:text-emerald-300"
                        >
                          {reorderChunks[wordIndex]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {scrambleOrder
                    .filter((index) => !reorderPicks.includes(index))
                    .map((index) => (
                      <button
                        key={`bank-${index}`}
                        type="button"
                        disabled={isGrading || isGraded}
                        onClick={() => {
                          setReorderPicks((prev) => [...prev, index]);
                          playMatnSfx("tap");
                        }}
                        className="rounded-lg whitespace-normal text-start leading-snug border border-gray-300 bg-white px-2.5 py-1 text-base font-medium text-gray-700 shadow-sm transition-colors hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-emerald-700 dark:hover:text-emerald-400"
                      >
                        {reorderChunks[index]}
                      </button>
                    ))}
                  {reorderPicks.length === reorderChunks.length && reorderChunks.length > 0 && (
                    <span className="flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-base font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <CheckCircle2 size={13} />
                      {t("اكتمل الترتيب", "Ordering complete")}
                    </span>
                  )}
                </div>
              </div>
            )}

            {activeType === "fill_blank" && (
              <div className="mt-4">
                <p className="text-base font-medium text-gray-700 dark:text-gray-300">
                  {t("أكمل الكلمات الناقصة من المتن", "Complete the missing words of the matn")}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3 leading-9 dark:border-gray-700 dark:bg-gray-800">
                  {answerWords.map((word, index) => {
                    const position = blankPosition.get(index);
                    if (position === undefined) {
                      return (
                        <span key={`word-${index}`} className="text-base text-gray-900 dark:text-gray-100">
                          {word}
                        </span>
                      );
                    }
                    return (
                      <input
                        key={`blank-${index}`}
                        type="text"
                        value={blankValues[position] ?? ""}
                        disabled={isGrading || isGraded}
                        onChange={(event) =>
                          setBlankValues((prev) => {
                            const next = [...prev];
                            next[position] = event.target.value;
                            return next;
                          })
                        }
                        aria-label={t("كلمة ناقصة", "Missing word")}
                        style={{ width: `${Math.max(4, word.length + 2)}ch` }}
                        className="rounded-lg border-b-2 border-emerald-400 bg-emerald-50/80 px-1.5 text-center text-base text-gray-900 outline-none transition-colors focus:border-emerald-600 disabled:opacity-60 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-gray-100"
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {activeType === "mcq" && (
              <div className="mt-4">
                <p className="text-base font-medium text-gray-700 dark:text-gray-300">
                  {t("اختر المقطع الصحيح من الخيارات", "Choose the correct passage from the options")}
                </p>
                <div className="mt-2 space-y-2">
                  {displayOptions.map((option, index) => {
                    const selected = mcqChoice === option;
                    return (
                      <button
                        key={`option-${index}`}
                        type="button"
                        disabled={isGrading || isGraded}
                        onClick={() => {
                          setMcqChoice(option);
                          playMatnSfx("tap");
                        }}
                        className={`flex w-full items-start gap-2.5 rounded-xl border-2 p-3 text-start transition-colors disabled:cursor-default ${
                          isGraded && selected
                            ? result?.isPassed
                              ? "border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/40"
                              : "border-red-400 bg-red-50 dark:border-red-700 dark:bg-red-950/40"
                            : selected
                              ? "border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/40"
                              : "border-gray-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/50 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-emerald-800"
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-sm font-medium ${
                            selected
                              ? "bg-emerald-600 text-white"
                              : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {OPTION_LETTERS[index] ?? index + 1}
                        </span>
                        <span className="flex-1 text-base font-medium leading-7 text-gray-900 dark:text-gray-100">
                          {option}
                        </span>
                        {selected && (
                          <CheckCircle2 size={18} className="mt-1 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Smart Hint Control */}
            {!isGraded && activeType !== "mcq" && answerWords.length > 0 && (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={isGrading || hintLevel >= 3}
                  onClick={() => {
                    setHintLevel((prev) => Math.min(3, prev + 1));
                    playMatnSfx("tap");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  <Lightbulb size={14} />
                  {hintLevel === 0
                    ? t("تلميح ذكي", "Smart hint")
                    : hintLevel < 3
                      ? t(`تلميح إضافي (${hintLevel}/3)`, `More hint (${hintLevel}/3)`)
                      : t("تم عرض التلميحات (3/3)", "Max hints shown (3/3)")}
                </button>
                {hintText && (
                  <p className="mt-2 rounded-xl border border-amber-200/70 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    {hintText}
                  </p>
                )}
              </div>
            )}

            {error && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}

            {result && (
              <motion.div
                key={`feedback-${currentPos}`}
                initial={result.isPassed ? { scale: 0.96, opacity: 0 } : { x: 0, opacity: 0 }}
                animate={
                  result.isPassed
                    ? { scale: 1, opacity: 1 }
                    : { x: [0, -6, 6, -4, 4, 0], opacity: 1 }
                }
                transition={{ duration: 0.35 }}
                aria-live="polite"
                className={`mt-4 rounded-xl border p-4 ${
                  result.isPassed
                    ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40"
                    : "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {result.isPassed ? (
                    <CheckCircle2 size={20} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <XCircle size={20} className="shrink-0 text-red-600 dark:text-red-400" />
                  )}
                  <span
                    className={`text-sm font-bold ${
                      result.isPassed
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-red-700 dark:text-red-300"
                    }`}
                  >
                    {result.isPassed
                      ? current.isSurprise
                        ? "أحسنت! ما زلت متقنًا للمتن السابق"
                        : t("أحسنت! إجابة صحيحة", "Well done!")
                      : t("راجع إجابتك وسنعيدها لتثبت", "Review — we will repeat it to reinforce")}
                  </span>
                  <span className="ms-auto text-2xl font-medium tabular-nums text-gray-900 dark:text-white">
                    <span dir="ltr">{result.score}%</span>
                  </span>
                </div>

                {(reviewMeta.xpEarned !== null || queuedThisTurn || reviewMeta.freezeUsedToday) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
                    {reviewMeta.xpEarned !== null && (
                      <motion.span
                        key={`xp-${xpPopKey}`}
                        initial={{ scale: 0.75, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-white"
                      >
                        <Zap size={11} />
                        <span dir="ltr">+{reviewMeta.xpEarned} XP</span>
                      </motion.span>
                    )}
                    {queuedThisTurn && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        <RotateCcw size={11} />
                        {t("أُعيد السؤال لنهاية الاختبار", "Re-queued for later")}
                      </span>
                    )}
                    {reviewMeta.freezeUsedToday && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                        <Shield size={11} />
                        {t("تم تفعيل درع السلسلة!", "Streak freeze activated!")}
                      </span>
                    )}
                  </div>
                )}

                <p className="mt-2 text-base leading-7 text-gray-700 dark:text-gray-300">
                  {result.feedback}
                </p>

                {result.score < 100 && (
                  <div className="mt-3 rounded-xl border border-emerald-200/70 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-900/80">
                    <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      {t("النص الصحيح للمراجعة:", "Reference correct answer:")}
                    </p>
                    <p className="mt-1.5 text-base font-medium leading-8 text-gray-900 dark:text-gray-100">
                      {current.correctAnswer}
                    </p>
                  </div>
                )}
              </motion.div>
            )}

            <button
              type="button"
              onClick={primaryAction}
              disabled={isGrading || (!isGraded && (!canSubmit || isVoiceListening))}
              className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border-b-4 px-5 py-3 text-base font-extrabold text-white transition-all active:translate-y-0.5 active:border-b-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                current.isSurprise && !isGraded
                  ? "border-amber-700 bg-amber-500 hover:bg-amber-600"
                  : "border-emerald-800 bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              {isGrading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {t("جارٍ التصحيح...", "Grading...")}
                </>
              ) : isGraded ? (
                isLast ? (
                  "إتمام الاختبار 🎯"
                ) : (
                  <>
                    <ArrowLeft size={16} />
                    {t("السؤال التالي", "Next Question")}
                  </>
                )
              ) : (
                <>
                  <CheckCircle2 size={16} />
                  {t("تحقق من الإجابة", "Check Answer")}
                </>
              )}
            </button>
          </motion.div>
        )}

        {quizState === "completed" && (
          <motion.div
            key="completed"
            {...cardMotion}
            className="rounded-3xl border-2 border-emerald-200/80 bg-white p-6 text-center shadow-lg dark:border-emerald-900/70 dark:bg-gray-900"
          >
            <span
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full shadow-md ${
                canJumpNext
                  ? "bg-amber-400 text-amber-950"
                  : "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
              }`}
            >
              <Trophy size={32} />
            </span>

            <h2 className="mt-4 text-xl font-extrabold text-gray-900 dark:text-white">
              {canJumpNext
                ? isTrophyLesson && allStageQuestionsPassed
                  ? "أحسنت! انتزعت الكأس الذهبي وأتممت المرحلة كاملة"
                  : nextDestination
                    ? `أحسنت! أتممت ${title || "الدرس"} وفتحت المحطة التالية`
                    : "تهانينا! أتممت جميع المراحل الحالية"
                : "اقتربت! أعد الدرس لإتقان جميع أسئلته وفتح الدرس التالي"}
            </h2>
            {lessonBonusXp > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">
                <Trophy size={13} />
                مكافأة إتمام الدرس: +{lessonBonusXp} XP
              </p>
            )}

            <div className="mt-5 grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300" dir="ltr">
                  {overallScore}%
                </p>
                <p className="mt-0.5 text-xs font-medium text-emerald-800/80 dark:text-emerald-200/80">
                  النتيجة
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
                <p className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300" dir="ltr">
                  +{sessionXp} XP
                </p>
                <p className="mt-0.5 text-xs font-medium text-amber-800/80 dark:text-amber-200/80">
                  نقاط الخبرة
                </p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40">
                <p className="text-xl font-bold tabular-nums text-sky-700 dark:text-sky-300" dir="ltr">
                  {firstTryCorrectCount}/{sessionUniqueCount}
                </p>
                <p className="mt-0.5 text-xs font-medium text-sky-800/80 dark:text-sky-200/80">
                  من أول مرة
                </p>
              </div>
            </div>

            {streak && (
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-start dark:border-gray-800 dark:bg-gray-800/60">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400">
                    <Flame size={15} />
                    سلسلة الأيام: {streak.currentStreak}
                  </span>
                  <span dir="ltr" className="text-gray-600 dark:text-gray-300">
                    {streak.todayXp}/{streak.dailyGoalXp} XP
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                  <div
                    className={`h-full rounded-full ${streak.goalCompleted ? "bg-emerald-500" : "bg-amber-500"}`}
                    style={{ width: `${goalPct}%` }}
                  />
                </div>
              </div>
            )}

            <ul className="mt-4 space-y-2 text-start">
              {sessionUniqueIndices.map((qIdx, pos) => {
                const question = questions[qIdx];
                const answer = userAnswers[qIdx];
                const passed = (answer?.score ?? 0) >= passThreshold;
                return (
                  <li
                    key={`${question.id ?? qIdx}-${pos}`}
                    className={`flex gap-3 rounded-xl border p-3 ${
                      question.isSurprise
                        ? "border-amber-300/80 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30"
                        : passed
                          ? "border-emerald-200/70 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                          : "border-red-200/70 bg-red-50/50 dark:border-red-900/60 dark:bg-red-950/20"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                        question.isSurprise
                          ? "bg-amber-500 text-white"
                          : passed
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                            : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                      }`}
                    >
                      {question.isSurprise ? <Zap size={13} className="fill-white" /> : pos + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-gray-900 dark:text-white">
                          {question.question}
                        </p>
                        {question.isSurprise && question.matnTitle && (
                          <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                            مباغت: {question.matnTitle}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                        {answer ? `الدرجة: ${answer.score}%` : "لم يُجب"}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex flex-col gap-2.5">
              {pendingSaves > 0 || (strictLessonMode && allStageQuestionsPassed && lessonSaveState === "saving") ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600/70 px-5 py-3 text-sm font-bold text-white"
                >
                  <Loader2 size={16} className="animate-spin" />
                  جارٍ حفظ تقدّمك وفتح الدرس التالي...
                </button>
              ) : strictLessonMode && allStageQuestionsPassed && lessonSaveState === "error" ? (
                <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/40">
                  <p className="text-xs font-bold text-red-700 dark:text-red-300">
                    {lessonSaveError || "تعذر حفظ إتمام الدرس"}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      lessonSavedRef.current = false;
                      setLessonSaveError(null);
                      setLessonSaveState("idle");
                      setLessonRetryNonce((n) => n + 1);
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                  >
                    <RotateCcw size={14} />
                    إعادة محاولة حفظ الإتمام
                  </button>
                </div>
              ) : canJumpNext &&
                nextDestination &&
                (!strictLessonMode || lessonSaveState === "saved" || isAdminPreview) ? (
                <Link
                  href={nextDestination.href}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border-b-4 px-5 py-3 text-base font-extrabold text-white shadow-sm transition-all active:translate-y-0.5 active:border-b-2 ${
                    isTrophyLesson
                      ? "border-amber-700 bg-amber-500 hover:bg-amber-600"
                      : "border-emerald-800 bg-emerald-600 hover:bg-emerald-700"
                  }`}
                >
                  <Sparkles size={17} />
                  {nextDestination.label}
                  <ArrowLeft size={17} />
                </Link>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row">
                <Link
                  href={backHref}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-bold text-gray-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  العودة إلى خريطة المراحل
                </Link>
                <button
                  type="button"
                  onClick={restartTest}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-bold text-gray-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <RotateCcw size={15} />
                  إعادة هذا الاختبار
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}