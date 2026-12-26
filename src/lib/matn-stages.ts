import {
  MATN_PASS_THRESHOLD,
  type MatnQuestionMode,
  type QuizProgressDTO,
} from "@/lib/matn-srs";
import { normalizeArabicText } from "@/lib/text-normalization";

export const STAGE_PASS_THRESHOLD = MATN_PASS_THRESHOLD;
export const LESSONS_PER_STAGE = 5;
export const TROPHY_LESSON_INDEX = 4;
export const MAX_TROPHY_QUESTIONS = 12;

export type StageStatus = "locked" | "active" | "completed";
export type LessonKind = "mcq" | "fill_blank" | "reorder" | "write" | "trophy";

export type StageQuizRow = {
  id: string;
  matnId: string;
  question: string;
  correctAnswer: string;
  type?: string | null;
  options?: unknown;
  createdAt?: Date | string;
};

export type StageMatnRow = {
  id: string;
  title: string;
  description: string | null;
  quizzes: StageQuizRow[];
};

export type LessonProgressDTO = {
  matnId: string;
  lessonIndex: number;
  bestScore: number;
  lastScore: number;
  attempts: number;
  isCompleted: boolean;
  completedAt: string | null;
};

export type StageNodeDTO = {
  index: number;
  lessonNumber: number;
  kind: LessonKind;
  isTrophy: boolean;
  label: string;
  title: string;
  description: string;
  quizIds: string[];
  status: StageStatus;
  passedCount: number;
  totalCount: number;
  bestScore: number;
  surpriseCount: number;
};

export type MatnStageDTO = {
  matnId: string;
  stageNumber: number;
  title: string;
  description: string | null;
  status: StageStatus;
  passedCount: number;
  totalCount: number;
  quizCount: number;
  surprisePoolCount: number;
  nodes: StageNodeDTO[];
};

export type LessonBlueprint = {
  kind: LessonKind;
  shortLabel: string;
  title: string;
  description: string;
};

export const LESSON_BLUEPRINTS: readonly LessonBlueprint[] = [
  {
    kind: "mcq",
    shortLabel: "فهم وتمييز",
    title: "الدرس 1: فهم وتمييز",
    description: "اختيار من متعدد لترسيخ معاني المتن وألفاظه الأساسية",
  },
  {
    kind: "fill_blank",
    shortLabel: "تثبيت الألفاظ",
    title: "الدرس 2: تثبيت الألفاظ",
    description: "إكمال الكلمات المفتاحية داخل سياق النص",
  },
  {
    kind: "reorder",
    shortLabel: "تركيب وترتيب",
    title: "الدرس 3: تركيب وترتيب",
    description: "إعادة بناء العبارات بترتيبها الصحيح لتثبيت التسلسل",
  },
  {
    kind: "write",
    shortLabel: "استدعاء وتسميع",
    title: "الدرس 4: استدعاء وتسميع",
    description: "استذكار حر بالكتابة أو التسميع الصوتي مع مراجعة مباغتة",
  },
  {
    kind: "trophy",
    shortLabel: "الكأس الذهبي",
    title: "الدرس 5: الكأس الذهبي",
    description: "تحدٍّ شامل لجميع محاور المرحلة بأنماط متنوعة لفتح المرحلة التالية",
  },
] as const;

export function makeLessonKey(matnId: string, lessonIndex: number): string {
  return `${matnId}:${lessonIndex}`;
}

function hashTextSeed(text: string, salt: number): number {
  let h = salt >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Picks the exact subset of quizzes belonging to lessonIndex (0..4) for a matn.
 * - Lessons 0..3 form four progressive, fruitful practice lessons (3+ items when n >= 3).
 * - Lesson 4 (Golden Trophy) spans the full stage (all items up to MAX_TROPHY_QUESTIONS).
 */
export function pickLessonQuizzes<T>(quizzes: T[], lessonIndex: number): T[] {
  const n = quizzes.length;
  if (n === 0) return [];
  const idx = Math.max(0, Math.min(TROPHY_LESSON_INDEX, lessonIndex));

  if (idx === TROPHY_LESSON_INDEX) {
    if (n <= MAX_TROPHY_QUESTIONS) return [...quizzes];
    const picked: T[] = [];
    for (let k = 0; k < MAX_TROPHY_QUESTIONS; k += 1) {
      const pos = Math.round((k * (n - 1)) / (MAX_TROPHY_QUESTIONS - 1));
      picked.push(quizzes[pos]);
    }
    return picked;
  }

  if (n <= 2) return [...quizzes];

  if (n === 3) {
    return [...quizzes];
  }

  if (n === 4) {
    const starts = [0, 1, 2, 3];
    const start = starts[idx];
    return [quizzes[start % n], quizzes[(start + 1) % n], quizzes[(start + 2) % n]];
  }

  if (n === 5) {
    const patterns = [
      [0, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
      [0, 2, 4],
    ];
    return patterns[idx].map((pos) => quizzes[pos]);
  }

  if (n >= 12) {
    const start = Math.floor((idx * n) / 4);
    const end = Math.floor(((idx + 1) * n) / 4);
    return quizzes.slice(start, end);
  }

  const size = 3;
  const maxStart = n - size;
  const start = Math.round((idx * maxStart) / 3);
  return quizzes.slice(start, start + size);
}

export function getLessonSurpriseCount(
  lessonIndex: number,
  previousPoolCount: number,
): number {
  if (previousPoolCount <= 0) return 0;
  if (lessonIndex === 3) return Math.min(1, previousPoolCount);
  if (lessonIndex === TROPHY_LESSON_INDEX) return Math.min(2, previousPoolCount);
  return 0;
}

export function isQuizPassed(
  quizId: string,
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
): boolean {
  const p = progressByQuizId[quizId];
  return Boolean(p && p.bestScore >= STAGE_PASS_THRESHOLD);
}

export function computeSurpriseCount(
  currentNodeSize: number,
  previousPoolCount: number,
): number {
  if (previousPoolCount <= 0 || currentNodeSize <= 0) return 0;
  return currentNodeSize >= 3 ? Math.min(2, previousPoolCount) : 1;
}

export function buildMatnStages(
  mutoon: StageMatnRow[],
  lessonProgressByKey: Record<string, LessonProgressDTO | undefined>,
  isAdmin = false,
): MatnStageDTO[] {
  let prevStageComplete = true;
  let previousPoolCount = 0;

  return mutoon.map((matn, idx) => {
    const stageNumber = idx + 1;
    const quizCount = matn.quizzes.length;
    const stageUnlocked = prevStageComplete || isAdmin;

    let nodes: StageNodeDTO[] = [];
    let completedLessons = 0;

    if (quizCount > 0) {
      let prevLessonDone = stageUnlocked;

      nodes = LESSON_BLUEPRINTS.map((bp, lessonIdx) => {
        const lessonQuizzes = pickLessonQuizzes(matn.quizzes, lessonIdx);
        const lp = lessonProgressByKey[makeLessonKey(matn.id, lessonIdx)];
        const isDone = Boolean(lp?.isCompleted);
        if (isDone) completedLessons += 1;

        let status: StageStatus;
        if (isDone) {
          status = "completed";
        } else if (prevLessonDone || isAdmin) {
          status = "active";
        } else {
          status = "locked";
        }

        prevLessonDone = isDone || isAdmin;

        return {
          index: lessonIdx,
          lessonNumber: lessonIdx + 1,
          kind: bp.kind,
          isTrophy: lessonIdx === TROPHY_LESSON_INDEX,
          label: bp.shortLabel,
          title: bp.title,
          description: bp.description,
          quizIds: lessonQuizzes.map((q) => q.id),
          status,
          passedCount: isDone ? 1 : 0,
          totalCount: lessonQuizzes.length,
          bestScore: lp?.bestScore ?? 0,
          surpriseCount: getLessonSurpriseCount(lessonIdx, previousPoolCount),
        };
      });
    }

    const totalCount = quizCount > 0 ? LESSONS_PER_STAGE : 0;
    const stageCompleted = quizCount > 0 && completedLessons === LESSONS_PER_STAGE;

    let stageStatus: StageStatus;
    if (quizCount === 0) {
      stageStatus = "locked";
    } else if (stageCompleted) {
      stageStatus = "completed";
    } else if (stageUnlocked) {
      stageStatus = "active";
    } else {
      stageStatus = "locked";
    }

    if (quizCount > 0) {
      prevStageComplete = prevStageComplete && stageCompleted;
    }

    const surprisePoolCount = previousPoolCount;
    previousPoolCount += quizCount;

    return {
      matnId: matn.id,
      stageNumber,
      title: matn.title,
      description: matn.description,
      status: stageStatus,
      passedCount: completedLessons,
      totalCount,
      quizCount,
      surprisePoolCount,
      nodes,
    };
  });
}

function pickMcqDistractors(
  quiz: StageQuizRow,
  sameMatnPool: StageQuizRow[],
  otherMutoonPool: StageQuizRow[],
  seedSalt: number,
): string[] {
  const seen = new Set<string>([normalizeArabicText(quiz.correctAnswer)]);
  const distractors: string[] = [];

  const tryPush = (candidate: string) => {
    const trimmed = candidate.trim();
    const norm = normalizeArabicText(trimmed);
    if (!trimmed || !norm || seen.has(norm) || distractors.length >= 3) return;
    seen.add(norm);
    distractors.push(trimmed);
  };

  if (Array.isArray(quiz.options)) {
    for (const opt of quiz.options) {
      if (typeof opt === "string") tryPush(opt);
    }
  }

  const sameShuffled = deterministicShuffle(
    sameMatnPool.filter((item) => item.id !== quiz.id),
    hashTextSeed(quiz.id, seedSalt + 11),
  );
  for (const item of sameShuffled) {
    if (distractors.length >= 3) break;
    tryPush(item.correctAnswer);
  }

  if (distractors.length < 3) {
    const otherShuffled = deterministicShuffle(
      otherMutoonPool,
      hashTextSeed(quiz.id, seedSalt + 29),
    );
    for (const item of otherShuffled) {
      if (distractors.length >= 3) break;
      tryPush(item.correctAnswer);
    }
  }

  return distractors;
}

function resolveLessonMode(
  desired: MatnQuestionMode,
  quiz: StageQuizRow,
  distractorCount: number,
): MatnQuestionMode {
  const wc = countWords(quiz.correctAnswer);

  if (desired === "mcq") {
    if (distractorCount >= 1) return "mcq";
    if (wc >= 2) return "fill_blank";
    return "write";
  }

  if (desired === "fill_blank") {
    if (wc >= 2) return "fill_blank";
    if (distractorCount >= 1) return "mcq";
    return "write";
  }

  if (desired === "reorder") {
    if (wc >= 3 && wc <= 18) return "reorder";
    if (wc >= 2) return "fill_blank";
    if (distractorCount >= 1) return "mcq";
    return "write";
  }

  if (desired === "voice") {
    return "voice";
  }

  return quiz.type === "voice" ? "voice" : "write";
}

export type BuiltLessonQuestion = {
  id: string;
  matnId: string;
  matnTitle: string;
  isSurprise: boolean;
  question: string;
  correctAnswer: string;
  type: MatnQuestionMode;
  options: string[] | null;
};

export function buildLessonSessionItems(
  allMutoon: StageMatnRow[],
  stageIdx: number,
  lessonIndex: number,
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
  now = new Date(),
): BuiltLessonQuestion[] {
  const currentMatn = allMutoon[stageIdx];
  if (!currentMatn || currentMatn.quizzes.length === 0) return [];

  const otherMutoonPool = allMutoon
    .filter((_, idx) => idx !== stageIdx)
    .flatMap((m) => m.quizzes);

  const selected = pickLessonQuizzes(currentMatn.quizzes, lessonIndex);
  const trophyCycle: readonly MatnQuestionMode[] = ["mcq", "fill_blank", "reorder", "write"];

  const lessonItems: BuiltLessonQuestion[] = selected.map((quiz, itemIdx) => {
    const distractors = pickMcqDistractors(
      quiz,
      currentMatn.quizzes,
      otherMutoonPool,
      lessonIndex * 97 + itemIdx * 13,
    );

    let desired: MatnQuestionMode;
    if (lessonIndex === 0) desired = "mcq";
    else if (lessonIndex === 1) desired = "fill_blank";
    else if (lessonIndex === 2) desired = "reorder";
    else if (lessonIndex === 3) desired = quiz.type === "voice" ? "voice" : "write";
    else desired = trophyCycle[itemIdx % trophyCycle.length];

    const resolvedType = resolveLessonMode(desired, quiz, distractors.length);

    return {
      id: quiz.id,
      matnId: quiz.matnId,
      matnTitle: currentMatn.title,
      isSurprise: false,
      question: quiz.question,
      correctAnswer: quiz.correctAnswer,
      type: resolvedType,
      options: resolvedType === "mcq" ? distractors : null,
    };
  });

  const earlierPool: SurpriseCandidate[] = allMutoon
    .slice(0, stageIdx)
    .flatMap((prevMatn) =>
      prevMatn.quizzes.map((q) => ({
        ...q,
        matnTitle: prevMatn.title,
      })),
    );

  const surpriseCount = getLessonSurpriseCount(lessonIndex, earlierPool.length);
  const pickedSurprises: BuiltLessonQuestion[] = pickSurpriseQuizzes(
    earlierPool,
    progressByQuizId,
    surpriseCount,
    now,
  ).map((quiz, sIdx) => {
    const distractors = pickMcqDistractors(
      quiz,
      allMutoon.find((m) => m.id === quiz.matnId)?.quizzes ?? [],
      allMutoon.filter((m) => m.id !== quiz.matnId).flatMap((m) => m.quizzes),
      701 + sIdx * 19,
    );
    const desired: MatnQuestionMode =
      quiz.type === "voice"
        ? "voice"
        : lessonIndex === TROPHY_LESSON_INDEX && sIdx === 0
          ? "mcq"
          : "fill_blank";
    const resolvedType = resolveLessonMode(desired, quiz, distractors.length);

    return {
      id: quiz.id,
      matnId: quiz.matnId,
      matnTitle: quiz.matnTitle,
      isSurprise: true,
      question: quiz.question,
      correctAnswer: quiz.correctAnswer,
      type: resolvedType,
      options: resolvedType === "mcq" ? distractors : null,
    };
  });

  return interleaveSurpriseQuestions(lessonItems, pickedSurprises);
}

export type SurpriseCandidate = StageQuizRow & {
  matnTitle: string;
};

export function pickSurpriseQuizzes(
  earlierQuizzes: SurpriseCandidate[],
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
  count: number,
  now = new Date(),
): SurpriseCandidate[] {
  if (count <= 0 || earlierQuizzes.length === 0) return [];
  const nowMs = now.getTime();

  const ranked = earlierQuizzes
    .map((quiz) => {
      const p = progressByQuizId[quiz.id];
      let bucket = 2;
      let score = 0;

      if (p && p.reviewCount > 0) {
        const dueMs = new Date(p.nextReviewAt).getTime();
        const lastMs = p.lastReviewedAt ? new Date(p.lastReviewedAt).getTime() : 0;
        if (dueMs <= nowMs) {
          bucket = 0;
          score = dueMs;
        } else if (p.lapses > 0 || p.bestScore < STAGE_PASS_THRESHOLD) {
          bucket = 1;
          score = -p.lapses * 1000 + p.bestScore;
        } else {
          bucket = 2;
          score = lastMs;
        }
      } else {
        bucket = 3;
        score = quiz.id.split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
      }

      return { quiz, bucket, score };
    })
    .sort((a, b) => a.bucket - b.bucket || a.score - b.score);

  const chosen: SurpriseCandidate[] = [];
  const usedMatnIds = new Set<string>();

  for (const item of ranked) {
    if (chosen.length >= count) break;
    if (!usedMatnIds.has(item.quiz.matnId)) {
      chosen.push(item.quiz);
      usedMatnIds.add(item.quiz.matnId);
    }
  }

  if (chosen.length < count) {
    const usedIds = new Set(chosen.map((q) => q.id));
    for (const item of ranked) {
      if (chosen.length >= count) break;
      if (!usedIds.has(item.quiz.id)) {
        chosen.push(item.quiz);
        usedIds.add(item.quiz.id);
      }
    }
  }

  return chosen;
}

export function interleaveSurpriseQuestions<T>(
  currentItems: T[],
  surpriseItems: T[],
): T[] {
  if (surpriseItems.length === 0) return [...currentItems];
  if (currentItems.length === 0) return [...surpriseItems];

  const merged = [...currentItems];
  surpriseItems.forEach((surprise, idx) => {
    const ratio = (idx + 1) / (surpriseItems.length + 1);
    const targetIdx = Math.min(
      merged.length,
      Math.max(1, Math.round(merged.length * ratio) + idx),
    );
    merged.splice(targetIdx, 0, surprise);
  });

  return merged;
}