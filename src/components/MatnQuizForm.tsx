"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, SyntheticEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  GripVertical,
  Lightbulb,
  ListChecks,
  Loader2,
  Mic,
  RotateCcw,
  Shield,
  Sparkles,
  TrendingDown,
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
  formatIntervalAr,
  formatIntervalEn,
  selectAdaptiveMode,
  sortQuizIdsForStudy,
} from "@/lib/matn-srs";
import { isMatnSfxMuted, playMatnSfx, setMatnSfxMuted } from "@/lib/matn-feedback-sound";
import VoiceRecitationControl from "@/components/matn/VoiceRecitationControl";
import HoldToReciteControl from "@/components/matn/HoldToReciteControl";

export interface MatnQuizQuestion {
  id?: string;
  matnId?: string;
  matnTitle?: string;
  question: string;
  correctAnswer: string;
  type?: string | null;
  options?: unknown;
}

const QUESTION_TYPES: readonly string[] = ["write", "reorder", "fill_blank", "mcq", "voice"];
const OPTION_LETTERS = ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح"];
const MAX_BLANKS = 3;
const MAX_REQUEUES_PER_ITEM = 2;
const SMART_SESSION_MAX = 12;
const SMART_NEW_CAP = 6;
const PASS_THRESHOLD = 85;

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

function buildSmartIndices(
  questions: MatnQuizQuestion[],
  progressMap: Record<string, QuizProgressDTO | undefined>,
): number[] {
  const indexed = questions.map((q, idx) => ({ id: q.id ?? `local-${idx}`, idx }));
  const sorted = sortQuizIdsForStudy(indexed, progressMap);

  const due: number[] = [];
  const struggling: number[] = [];
  const unseen: number[] = [];
  const mastered: number[] = [];

  for (const entry of sorted) {
    const p = questions[entry.idx]?.id ? progressMap[questions[entry.idx].id!] : undefined;
    if (!p || p.reviewCount === 0) unseen.push(entry.idx);
    else if (p.isDue) due.push(entry.idx);
    else if (p.masteryLevel === 0) struggling.push(entry.idx);
    else mastered.push(entry.idx);
  }

  const picked: number[] = [];
  for (const i of due) if (picked.length < SMART_SESSION_MAX) picked.push(i);
  for (const i of struggling) if (picked.length < SMART_SESSION_MAX) picked.push(i);

  let addedNew = 0;
  for (const i of unseen) {
    if (picked.length >= SMART_SESSION_MAX) break;
    if (picked.length > 0 && addedNew >= SMART_NEW_CAP) break;
    picked.push(i);
    addedNew += 1;
  }

  if (picked.length === 0) {
    for (const i of mastered) if (picked.length < Math.min(8, SMART_SESSION_MAX)) picked.push(i);
  }

  return picked.length > 0 ? picked : indexed.map((entry) => entry.idx);
}

interface MatnQuizFormProps {
  title?: string;
  matnId?: string;
  questions: MatnQuizQuestion[];
  initialProgress?: Record<string, QuizProgressDTO>;
  initialStreak?: StreakDTO | null;
  isDailyReview?: boolean;
  showMatnBadge?: boolean;
}

type AnswerRecord = {
  text: string;
  score: number;
  feedback: string;
  isPassed: boolean;
  xpEarned?: number;
  intervalLabelAr?: string;
  intervalLabelEn?: string;
};

type QuizState = "welcome" | "active" | "completed";
type SessionMode = "smart" | "all";
type ReviewSaveMeta = {
  saving: boolean;
  xpEarned: number | null;
  intervalLabelAr: string | null;
  intervalLabelEn: string | null;
  freezeUsedToday: boolean;
};

export default function MatnQuizForm({
  title,
  questions,
  initialProgress,
  initialStreak,
  isDailyReview = false,
  showMatnBadge = false,
}: MatnQuizFormProps) {
  const { lang, t } = useLang();
  const totalQuestions = questions.length;

  const [progressMap, setProgressMap] = useState<Record<string, QuizProgressDTO>>(
    () => initialProgress ?? {},
  );
  const [streak, setStreak] = useState<StreakDTO | null>(() => initialStreak ?? null);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(true);
  const [sessionMode, setSessionMode] = useState<SessionMode>("smart");

  const [quizState, setQuizState] = useState<QuizState>("welcome");
  const [sessionUniqueIndices, setSessionUniqueIndices] = useState<number[]>(() =>
    questions.map((_, i) => i),
  );
  const [queue, setQueue] = useState<number[]>(() => questions.map((_, i) => i));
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
    saving: false,
    xpEarned: null,
    intervalLabelAr: null,
    intervalLabelEn: null,
    freezeUsedToday: false,
  });
  const [isGrading, setIsGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState(false);

  const [combo, setCombo] = useState(0);
  const [sessionXp, setSessionXp] = useState(0);
  const [xpPopKey, setXpPopKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const gradingRef = useRef(false);
  const mountedRef = useRef(true);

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
  }, [quizState, currentPos]);

  const summary = useMemo(() => {
    let due = 0;
    let struggling = 0;
    let mastered = 0;
    let unseen = 0;
    let strengthSum = 0;
    for (const q of questions) {
      const p = q.id ? progressMap[q.id] : undefined;
      if (!p || p.reviewCount === 0) {
        unseen += 1;
      } else {
        strengthSum += p.strengthPercent;
        if (p.isDue) due += 1;
        if (p.masteryLevel >= 3 && !p.isDue) mastered += 1;
        else if (p.masteryLevel === 0) struggling += 1;
      }
    }
    const avgStrength = totalQuestions > 0 ? Math.round(strengthSum / totalQuestions) : 0;
    return { due, struggling, mastered, unseen, avgStrength };
  }, [questions, progressMap, totalQuestions]);

  const smartIndices = useMemo(
    () => buildSmartIndices(questions, progressMap),
    [questions, progressMap],
  );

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

  // Build MCQ options only when baseType is mcq (fallback to write if < 2 options).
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
    // On a reinforcement retry inside the same session, gently scaffold write -> fill_blank.
    if (isReinforcementTurn && normalizedBaseType === "write" && answerWords.length >= 2) {
      return "fill_blank";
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
  ]);

  const adaptiveShift =
    activeType === normalizedBaseType
      ? null
      : isReinforcementTurn ||
          (baseProgress && baseProgress.masteryLevel === 0 && baseProgress.lapses >= 2)
        ? "scaffold"
        : "upgrade";

  const scrambleOrder = useMemo(
    () =>
      current
        ? shuffleWithSeed(
            answerWords.map((_, index) => index),
            hashSeed(current.correctAnswer, currentIndex + 1),
          )
        : [],
    [answerWords, current, currentIndex],
  );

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
    if (activeType === "reorder") {
      let targetPos = reorderPicks.length;
      for (let i = 0; i < reorderPicks.length; i += 1) {
        if (answerWords[reorderPicks[i]] !== answerWords[i]) {
          targetPos = i;
          break;
        }
      }
      const word = answerWords[Math.min(targetPos, answerWords.length - 1)];
      if (hintLevel === 1) {
        return t(
          `تلميح: الكلمة رقم ${targetPos + 1} تبدأ بـ «${word.slice(0, 2)}»`,
          `Hint: Word #${targetPos + 1} starts with "${word.slice(0, 2)}"`,
        );
      }
      return t(
        `تلميح: الكلمة رقم ${targetPos + 1} هي «${word}»`,
        `Hint: Word #${targetPos + 1} is "${word}"`,
      );
    }
    if (activeType === "fill_blank" && blankIndices.length > 0) {
      const nextEmptyPos = blankIndices.findIndex(
        (_, pos) => (blankValues[pos] ?? "").trim().length === 0,
      );
      const pos = nextEmptyPos >= 0 ? nextEmptyPos : 0;
      const targetWord = answerWords[blankIndices[pos]] ?? answerWords[0];
      if (hintLevel === 1) {
        return t(
          `تلميح: الفراغ رقم ${pos + 1} يبدأ بـ «${targetWord.slice(0, 2)}» (${targetWord.length} أحرف)`,
          `Hint: Blank #${pos + 1} starts with "${targetWord.slice(0, 2)}" (${targetWord.length} chars)`,
        );
      }
      return t(
        `تلميح: الفراغ رقم ${pos + 1} هو «${targetWord}»`,
        `Hint: Blank #${pos + 1} is "${targetWord}"`,
      );
    }
    // write / voice
    const revealCount = Math.min(answerWords.length, hintLevel === 1 ? 2 : Math.min(4, hintLevel + 1));
    return t(
      `تلميح: يبدأ المقطع بـ «${answerWords.slice(0, revealCount).join(" ")}...»`,
      `Hint: Starts with "${answerWords.slice(0, revealCount).join(" ")}..."`,
    );
  }, [activeType, answerWords, blankIndices, blankValues, current, hintLevel, reorderPicks, t]);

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
    setReviewMeta({
      saving: false,
      xpEarned: null,
      intervalLabelAr: null,
      intervalLabelEn: null,
      freezeUsedToday: false,
    });
  };

  const startSession = (mode: SessionMode) => {
    const picked =
      mode === "all" ? questions.map((_, i) => i) : buildSmartIndices(questions, progressMap);
    setSessionMode(mode);
    setSessionUniqueIndices(picked);
    setQueue(picked);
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
      return reorderPicks.map((index) => answerWords[index]).filter(Boolean).join(" ");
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
      ? answerWords.length > 0 && reorderPicks.length === answerWords.length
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
    setReviewMeta({
      saving: true,
      xpEarned: null,
      intervalLabelAr: null,
      intervalLabelEn: null,
      freezeUsedToday: false,
    });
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
        if (!res.ok || !data?.ok) {
          setReviewMeta((prev) => ({ ...prev, saving: false }));
          return;
        }
        const xp = typeof data.xpEarned === "number" ? data.xpEarned : 0;
        const labelAr =
          typeof data.intervalLabelAr === "string"
            ? data.intervalLabelAr
            : formatIntervalAr(data.progress?.intervalDays ?? 0, score >= PASS_THRESHOLD);
        const labelEn =
          typeof data.intervalLabelEn === "string"
            ? data.intervalLabelEn
            : formatIntervalEn(data.progress?.intervalDays ?? 0, score >= PASS_THRESHOLD);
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
            [qIndex]: {
              ...existing,
              xpEarned: (existing.xpEarned ?? 0) + xp,
              intervalLabelAr: labelAr,
              intervalLabelEn: labelEn,
            },
          };
        });
        setReviewMeta({
          saving: false,
          xpEarned: xp,
          intervalLabelAr: labelAr,
          intervalLabelEn: labelEn,
          freezeUsedToday: freezeUsed,
        });
      } catch {
        if (mountedRef.current) {
          setReviewMeta((prev) => ({ ...prev, saving: false }));
        }
      }
    })();
  };

  const finalizeGradedResult = (text: string, graded: GradeMatnResult) => {
    const score = Math.min(100, Math.max(0, Math.round(graded.score)));
    const isPassed = score >= PASS_THRESHOLD;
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

    // Instant client-side check for structured modes (exact normalized match -> 100%).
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
        // Natural await with no client abort so grading always completes.
        const res = await fetch("/api/grade-matn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentAnswer: text, correctAnswer: current.correctAnswer }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          if (typeof data?.details === "string") {
            console.error("Server Error Details:", data.details);
          }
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

  const overallScore =
    sessionUniqueIndices.length > 0
      ? Math.round(
          sessionUniqueIndices.reduce((sum, idx) => sum + (userAnswers[idx]?.score ?? 0), 0) /
            sessionUniqueIndices.length,
        )
      : 0;
  const overallPassed = overallScore >= PASS_THRESHOLD;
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
    <div className="w-full max-w-2xl mx-auto">
      {/* Live HUD (active & completed) */}
      {quizState !== "welcome" && (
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
                  ? t("اكتملت الجلسة", "Session complete")
                  : t(
                      `أُتقن ${masteredInSessionCount} من ${sessionUniqueCount} (${currentPos + 1}/${queue.length})`,
                      `Mastered ${masteredInSessionCount} of ${sessionUniqueCount} (${currentPos + 1}/${queue.length})`,
                    )}
              </span>
              <span dir="ltr">{Math.round(progressPercent)}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressPercent)}
              aria-label={t("تقدم الجلسة", "Session progress")}
              className="h-3 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800"
            >
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-400"
                style={{ width: `${progressPercent}%`, transition: "width 0.45s cubic-bezier(.22,1,.36,1)" }}
              />
            </div>
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        {quizState === "welcome" && (
          <motion.div
            key="welcome"
            {...cardMotion}
            className="rounded-2xl border border-gray-200/80 bg-white px-6 py-8 text-center shadow-md dark:border-gray-800 dark:bg-gray-900 sm:px-8"
          >
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25">
              <Sparkles size={28} />
            </span>
            <h2 className="mt-4 text-xl font-bold text-gray-900 dark:text-white">
              {title || (isDailyReview ? t("مراجعة اليوم الذكية", "Daily Smart Review") : t("التسميع الذكي", "Smart Recitation"))}
            </h2>

            {/* Compact SRS Status Chips */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ListChecks size={13} />
                {t(`${totalQuestions} أسئلة`, `${totalQuestions} questions`)}
              </span>
              {summary.due > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  {t(`مستحق اليوم: ${summary.due}`, `Due today: ${summary.due}`)}
                </span>
              )}
              {summary.struggling > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                  {t(`يحتاج تثبيتًا: ${summary.struggling}`, `Needs focus: ${summary.struggling}`)}
                </span>
              )}
              {summary.mastered > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-teal-700 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300">
                  {t(`متقَن: ${summary.mastered}`, `Mastered: ${summary.mastered}`)}
                </span>
              )}
            </div>

            {/* Memory Strength Bar */}
            {summary.avgStrength > 0 && (
              <div className="mx-auto mt-4 max-w-xs text-start">
                <div className="mb-1 flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400">
                  <span>{t("قوّة الحفظ الحالية", "Current memory strength")}</span>
                  <span dir="ltr">{summary.avgStrength}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                  <div
                    className={`h-full rounded-full ${
                      summary.due > 0 ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${summary.avgStrength}%` }}
                  />
                </div>
              </div>
            )}

            {/* Streak & Daily Goal Snapshot */}
            {streak && (
              <div className="mx-auto mt-4 flex max-w-sm items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50/80 px-3.5 py-2.5 text-xs dark:border-gray-800 dark:bg-gray-800/60">
                <span className="inline-flex items-center gap-1 font-bold text-orange-600 dark:text-orange-400">
                  <Flame size={15} />
                  {t(`${streak.currentStreak} يوم`, `${streak.currentStreak}d`)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                    <span>{t("الهدف اليومي", "Daily goal")}</span>
                    <span dir="ltr">{streak.todayXp}/{streak.dailyGoalXp} XP</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${goalPct}%` }}
                    />
                  </div>
                </div>
                <span
                  title={t("تجميد تلقائي للسلسلة", "Auto streak freeze")}
                  className="inline-flex items-center gap-0.5 font-semibold text-sky-600 dark:text-sky-400"
                >
                  <Shield size={13} />
                  <span dir="ltr">{streak.streakFreezeCount}</span>
                </span>
              </div>
            )}

            <p className="mx-auto mt-4 max-w-sm text-sm leading-6 text-gray-600 dark:text-gray-400">
              {t(
                "يرتّب النظام المقاطع بذكاء حسب التكرار المتباعد (SM-2)، ويُعيد أي خطأ في نهاية الجلسة حتى يثبت الحفظ.",
                "Smartly orders passages with spaced repetition (SM-2) and re-queues mistakes until mastered.",
              )}
            </p>

            {/* Adaptive Difficulty Toggle */}
            <label className="mx-auto mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
              <input
                type="checkbox"
                checked={adaptiveEnabled}
                onChange={(e) => setAdaptiveEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              {t(
                "تدرّج الصعوبة تلقائيًا (تسهيل عند التعثّر وترقية عند الإتقان)",
                "Auto-adjust difficulty (scaffold struggles, escalate mastery)",
              )}
            </label>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => startSession("smart")}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-base font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
              >
                <Sparkles size={17} />
                {smartIndices.length < totalQuestions
                  ? t(`ابدأ الجلسة الذكية (${smartIndices.length})`, `Start Smart Session (${smartIndices.length})`)
                  : t("ابدأ المراجعة الذكية", "Start Smart Review")}
              </button>
              {smartIndices.length < totalQuestions && (
                <button
                  type="button"
                  onClick={() => startSession("all")}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-gray-700 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  {t(`كل الأسئلة (${totalQuestions})`, `All (${totalQuestions})`)}
                </button>
              )}
            </div>
          </motion.div>
        )}

        {quizState === "active" && (
          <motion.div
            key={`pos-${currentPos}-q-${currentIndex}`}
            ref={cardRef}
            {...cardMotion}
            onKeyDown={handleKeyDown}
            className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-md dark:border-gray-800 dark:bg-gray-900 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                  isReinforcementTurn
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                }`}
              >
                {currentPos + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    {getModeLabel(activeType, t)}
                  </span>
                  {showMatnBadge && current.matnTitle && (
                    <span className="rounded-full border border-gray-200 bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                      {current.matnTitle}
                    </span>
                  )}
                  {isReinforcementTurn && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      <RotateCcw size={11} />
                      {t("إعادة تثبيت", "Reinforcement")}
                    </span>
                  )}
                  {baseProgress?.isDue && baseProgress.reviewCount > 0 && !isReinforcementTurn && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                      {t("مراجعة مستحقّة", "Due review")}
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
                  {t("رتّب الكلمات لتكوين المقطع الصحيح", "Arrange the words to form the correct passage")}
                </p>
                <div className="mt-2 min-h-[3.5rem] rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/60 p-2.5 dark:border-emerald-800 dark:bg-emerald-950/30">
                  {reorderPicks.length === 0 ? (
                    <p className="p-1 text-base font-medium text-gray-400 dark:text-gray-500">
                      {t("انقر الكلمات بالترتيب من لوحة الكلمات أدناه", "Tap the words in order from the word bank below")}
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
                          className="rounded-lg border border-emerald-500 bg-white px-2.5 py-1 text-base font-medium text-emerald-700 shadow-sm transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-60 dark:border-emerald-700 dark:bg-gray-900 dark:text-emerald-300"
                        >
                          {answerWords[wordIndex]}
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
                        className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-base font-medium text-gray-700 shadow-sm transition-colors hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-emerald-700 dark:hover:text-emerald-400"
                      >
                        {answerWords[index]}
                      </button>
                    ))}
                  {reorderPicks.length === answerWords.length && answerWords.length > 0 && (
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
                      ? t("أحسنت! تم اجتياز الحفظ", "Passed — well done!")
                      : t("راجع إجابتك وصححها", "Review and correct your answer")}
                  </span>
                  <span className="ms-auto text-2xl font-medium tabular-nums text-gray-900 dark:text-white">
                    <span dir="ltr">{result.score}%</span>
                  </span>
                </div>

                {/* XP & Next SM-2 Review Badge */}
                {(reviewMeta.saving || reviewMeta.xpEarned !== null || queuedThisTurn) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
                    {reviewMeta.saving && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-0.5 text-gray-600 dark:bg-gray-900/60 dark:text-gray-300">
                        <Loader2 size={11} className="animate-spin" />
                        {t("جارٍ جدولة المراجعة...", "Scheduling review...")}
                      </span>
                    )}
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
                    {reviewMeta.intervalLabelAr && (
                      <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-emerald-800 dark:border-emerald-800 dark:bg-gray-900 dark:text-emerald-300">
                        {lang === "ar" ? reviewMeta.intervalLabelAr : reviewMeta.intervalLabelEn}
                      </span>
                    )}
                    {queuedThisTurn && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        <RotateCcw size={11} />
                        {t("أُضيف لإعادة التثبيت في نهاية الجلسة", "Queued for reinforcement later in session")}
                      </span>
                    )}
                    {reviewMeta.freezeUsedToday && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                        <Shield size={11} />
                        {t("تم تفعيل تجميد السلسلة لحماية تقدمك!", "Streak freeze saved your streak!")}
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
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-base font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isGrading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {t("جارٍ التصحيح...", "Grading...")}
                </>
              ) : isGraded ? (
                isLast ? (
                  t("عرض النتيجة النهائية 🎯", "Show Final Result 🎯")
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
            onKeyDown={handleKeyDown}
            className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-md dark:border-gray-800 dark:bg-gray-900 sm:p-6"
          >
            <div className="flex items-center gap-2">
              {overallPassed ? (
                <CheckCircle2 size={22} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <XCircle size={22} className="shrink-0 text-amber-500 dark:text-amber-400" />
              )}
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                {overallPassed
                  ? t("أحسنت! جلسة موفّقة ومثمرة", "Great session — well done!")
                  : t("ملخص الجلسة وموعد المراجعة القادمة", "Session summary & next review")}
              </h2>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300" dir="ltr">
                  {overallScore}%
                </p>
                <p className="mt-0.5 text-xs font-medium text-emerald-800/80 dark:text-emerald-200/80">
                  {t("الإتقان النهائي", "Final mastery")}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center dark:border-amber-900 dark:bg-amber-950/40">
                <p className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300" dir="ltr">
                  +{sessionXp} XP
                </p>
                <p className="mt-0.5 text-xs font-medium text-amber-800/80 dark:text-amber-200/80">
                  {t("نقاط الخبرة", "XP earned")}
                </p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-center dark:border-sky-900 dark:bg-sky-950/40">
                <p className="text-xl font-bold tabular-nums text-sky-700 dark:text-sky-300" dir="ltr">
                  {firstTryCorrectCount}/{sessionUniqueCount}
                </p>
                <p className="mt-0.5 text-xs font-medium text-sky-800/80 dark:text-sky-200/80">
                  {t("من أول محاولة", "First try")}
                </p>
              </div>
            </div>

            {streak && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/60">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400">
                    <Flame size={15} />
                    {t(`سلسلة اليوم: ${streak.currentStreak} أيام`, `Streak: ${streak.currentStreak} days`)}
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
                {streak.goalCompleted && (
                  <p className="mt-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {t("بارك الله فيك! أتممت هدفك اليومي في الحفظ 🎉", "Daily goal complete — great consistency!")}
                  </p>
                )}
              </div>
            )}

            <ul className="mt-4 space-y-2">
              {sessionUniqueIndices.map((qIdx, pos) => {
                const question = questions[qIdx];
                const answer = userAnswers[qIdx];
                const passed = (answer?.score ?? 0) >= PASS_THRESHOLD;
                const scheduleLabel =
                  lang === "ar" ? answer?.intervalLabelAr : answer?.intervalLabelEn;
                return (
                  <li
                    key={`${question.id ?? qIdx}-${pos}`}
                    className={`flex gap-3 rounded-xl border p-3 ${
                      answer && answer.score < 100
                        ? "border-amber-200/70 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/20"
                        : "border-emerald-200/70 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-medium ${
                        passed
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                      }`}
                    >
                      {pos + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-base font-medium text-gray-900 dark:text-white">
                          {question.question}
                        </p>
                        {showMatnBadge && question.matnTitle && (
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                            {question.matnTitle}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-300">
                        <span>
                          {answer
                            ? `${t("درجتك: ", "Score: ")}${answer.score}%`
                            : t("لم يُجب", "Unanswered")}
                        </span>
                        {scheduleLabel && (
                          <span className="rounded-full bg-white px-2 py-0.5 text-emerald-700 border border-emerald-200/70 dark:bg-gray-900 dark:text-emerald-300 dark:border-emerald-900">
                            {scheduleLabel}
                          </span>
                        )}
                      </div>
                      {answer && answer.score < 100 && (
                        <div className="mt-1.5 rounded-lg border border-emerald-200/70 bg-white p-2 dark:border-gray-700 dark:bg-gray-900/80">
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            {t("النص الصحيح للمراجعة:", "Reference correct answer:")}
                          </p>
                          <p className="mt-0.5 text-sm font-medium leading-6 text-gray-900 dark:text-gray-100">
                            {question.correctAnswer}
                          </p>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => startSession("smart")}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-base font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <Sparkles size={16} />
                {t("جلسة ذكية جديدة", "New smart session")}
              </button>
              {sessionMode === "smart" && smartIndices.length < totalQuestions && (
                <button
                  type="button"
                  onClick={() => startSession("all")}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                >
                  <RotateCcw size={15} />
                  {t("مراجعة الكل", "Review all")}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}