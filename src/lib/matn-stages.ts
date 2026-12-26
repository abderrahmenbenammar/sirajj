import {
  MATN_PASS_THRESHOLD,
  type MatnQuestionMode,
  type QuizProgressDTO,
} from "@/lib/matn-srs";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  type LessonBlueprintConfig,
  type LessonKind,
  type MatnPathSettingsDTO,
} from "@/lib/matn-settings";
import { normalizeArabicText } from "@/lib/text-normalization";

export const STAGE_PASS_THRESHOLD = MATN_PASS_THRESHOLD;
export const LESSONS_PER_STAGE = DEFAULT_MATN_PATH_SETTINGS.lessonsPerStage;
export const TROPHY_LESSON_INDEX = DEFAULT_MATN_PATH_SETTINGS.lessonsPerStage - 1;
export const QUESTIONS_PER_LESSON = DEFAULT_MATN_PATH_SETTINGS.questionsPerLesson;
export const MAX_TROPHY_QUESTIONS = DEFAULT_MATN_PATH_SETTINGS.trophyQuestionsCount;

export type StageStatus = "locked" | "active" | "completed";
export type { LessonKind };

export type StageQuizRow = {
  id: string;
  matnId: string;
  question: string;
  correctAnswer: string;
  type?: string | null;
  options?: unknown;
  lessonIndex?: number | null;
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

export type LessonBlueprint = LessonBlueprintConfig;
export const LESSON_BLUEPRINTS: readonly LessonBlueprint[] =
  DEFAULT_MATN_PATH_SETTINGS.lessonBlueprints;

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

export function getLessonSurpriseCount(
  lessonIndex: number,
  previousPoolCount: number,
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
): number {
  if (!settings.surpriseEnabled || previousPoolCount <= 0) return 0;
  const trophyIdx = settings.lessonsPerStage - 1;
  if (lessonIndex === trophyIdx) {
    return Math.min(settings.trophySurpriseCount, previousPoolCount);
  }
  if (trophyIdx >= 1 && lessonIndex === trophyIdx - 1) {
    return Math.min(settings.preTrophySurpriseCount, previousPoolCount);
  }
  return 0;
}

export function getLessonCounts(
  matnQuizCount: number,
  lessonIndex: number,
  previousPoolCount: number,
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
): {
  baseTargetCount: number;
  baseCount: number;
  surpriseCount: number;
  totalSessionCount: number;
} {
  if (matnQuizCount <= 0) {
    return { baseTargetCount: 0, baseCount: 0, surpriseCount: 0, totalSessionCount: 0 };
  }

  const trophyIdx = settings.lessonsPerStage - 1;
  const idx = Math.max(0, Math.min(trophyIdx, lessonIndex));
  const rawTarget =
    idx === trophyIdx ? settings.trophyQuestionsCount : settings.questionsPerLesson;
  const rawSurprise = getLessonSurpriseCount(idx, previousPoolCount, settings);

  let surpriseCount = rawSurprise;
  let baseTargetCount = rawTarget;

  if (settings.surpriseIncludeInTotal && rawSurprise > 0) {
    surpriseCount = Math.min(rawSurprise, Math.max(0, rawTarget - 1));
    baseTargetCount = Math.max(1, rawTarget - surpriseCount);
  }

  const baseCount = Math.min(matnQuizCount, baseTargetCount);
  return {
    baseTargetCount,
    baseCount,
    surpriseCount,
    totalSessionCount: baseCount + surpriseCount,
  };
}

/**
 * Picks the exact subset of quizzes belonging to lessonIndex for a matn.
 * Must stay perfectly aligned between UI display, session build, and lesson-complete verification.
 */
export function pickLessonQuizzes<T extends { lessonIndex?: number | null }>(
  quizzes: T[],
  lessonIndex: number,
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
  overrideCount?: number,
): T[] {
  const n = quizzes.length;
  if (n === 0) return [];
  const trophyIdx = settings.lessonsPerStage - 1;
  const idx = Math.max(0, Math.min(trophyIdx, lessonIndex));

  // Prefer explicit questions assigned to this exact lesson slot when present.
  const assigned = quizzes.filter((q) => q.lessonIndex === idx);
  if (assigned.length > 0) {
    return assigned;
  }
  const targetCount = Math.max(
    1,
    overrideCount ??
      (idx === trophyIdx ? settings.trophyQuestionsCount : settings.questionsPerLesson),
  );

  if (n <= targetCount) {
    if (
      settings.rotateQuestionsAcrossLessons &&
      n === targetCount &&
      idx < trophyIdx &&
      n > 1
    ) {
      const shift = idx % n;
      return [...quizzes.slice(shift), ...quizzes.slice(0, shift)];
    }
    return [...quizzes];
  }

  if (targetCount === 1) {
    const pos =
      idx === trophyIdx
        ? Math.floor((n - 1) / 2)
        : Math.round((idx * (n - 1)) / Math.max(1, trophyIdx - 1));
    return [quizzes[pos]];
  }

  if (idx === trophyIdx) {
    const picked: T[] = [];
    for (let k = 0; k < targetCount; k += 1) {
      const pos = Math.round((k * (n - 1)) / (targetCount - 1));
      picked.push(quizzes[pos]);
    }
    return picked;
  }

  const maxStart = n - targetCount;
  const denom = Math.max(1, trophyIdx - 1);
  const start = Math.round((idx * maxStart) / denom);
  return quizzes.slice(start, start + targetCount);
}

export function isQuizPassed(
  quizId: string,
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
  passThreshold = STAGE_PASS_THRESHOLD,
): boolean {
  const p = progressByQuizId[quizId];
  return Boolean(p && p.bestScore >= passThreshold);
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
  bypassLock = false,
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
): MatnStageDTO[] {
  let prevStageComplete = true;
  let previousPoolCount = 0;
  const lessonsPerStage = settings.lessonsPerStage;
  const trophyIdx = lessonsPerStage - 1;
  const blueprints = settings.lessonBlueprints;

  return mutoon.map((matn, idx) => {
    const stageNumber = idx + 1;
    const quizCount = matn.quizzes.length;
    const stageUnlocked = !settings.enforceSequence || prevStageComplete || bypassLock;

    let nodes: StageNodeDTO[] = [];
    let completedLessons = 0;

    if (quizCount > 0) {
      let prevLessonDone = stageUnlocked;

      nodes = blueprints.slice(0, lessonsPerStage).map((bp, lessonIdx) => {
        const counts = getLessonCounts(quizCount, lessonIdx, previousPoolCount, settings);
        const lessonQuizzes = pickLessonQuizzes(
          matn.quizzes,
          lessonIdx,
          settings,
          counts.baseTargetCount,
        );
        const lp = lessonProgressByKey[makeLessonKey(matn.id, lessonIdx)];
        const isDone = Boolean(lp?.isCompleted);
        if (isDone) completedLessons += 1;

        let status: StageStatus;
        if (isDone) {
          status = "completed";
        } else if (!settings.enforceSequence || prevLessonDone || bypassLock) {
          status = "active";
        } else {
          status = "locked";
        }

        prevLessonDone = !settings.enforceSequence || isDone || bypassLock;

        return {
          index: lessonIdx,
          lessonNumber: lessonIdx + 1,
          kind: lessonIdx === trophyIdx ? "trophy" : bp.kind,
          isTrophy: lessonIdx === trophyIdx,
          label: bp.shortLabel,
          title: bp.title,
          description: bp.description,
          quizIds: lessonQuizzes.map((q) => q.id),
          status,
          passedCount: isDone ? 1 : 0,
          totalCount: lessonQuizzes.length,
          bestScore: lp?.bestScore ?? 0,
          surpriseCount: counts.surpriseCount,
        };
      });
    }

    const totalCount = quizCount > 0 ? lessonsPerStage : 0;
    const stageCompleted = quizCount > 0 && completedLessons === lessonsPerStage;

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

    if (quizCount > 0 && settings.enforceSequence) {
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

function normalizeQuizType(value: string | null | undefined): MatnQuestionMode | null {
  if (
    value === "write" ||
    value === "reorder" ||
    value === "fill_blank" ||
    value === "mcq" ||
    value === "voice"
  ) {
    return value;
  }
  return null;
}

function resolveLessonMode(
  desired: MatnQuestionMode,
  quiz: StageQuizRow,
  distractorCount: number,
  reorderMaxWords: number,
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
    void reorderMaxWords;
    if (wc >= 3) return "reorder";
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
  settingsOrNow: MatnPathSettingsDTO | Date = DEFAULT_MATN_PATH_SETTINGS,
  maybeNow?: Date,
): BuiltLessonQuestion[] {
  const settings =
    settingsOrNow instanceof Date ? DEFAULT_MATN_PATH_SETTINGS : settingsOrNow;
  const now = settingsOrNow instanceof Date ? settingsOrNow : (maybeNow ?? new Date());

  const currentMatn = allMutoon[stageIdx];
  if (!currentMatn || currentMatn.quizzes.length === 0) return [];

  const trophyIdx = settings.lessonsPerStage - 1;
  const earlierPool: SurpriseCandidate[] = allMutoon
    .slice(0, stageIdx)
    .flatMap((prevMatn) =>
      prevMatn.quizzes.map((q) => ({
        ...q,
        matnTitle: prevMatn.title,
      })),
    );

  const counts = getLessonCounts(
    currentMatn.quizzes.length,
    lessonIndex,
    earlierPool.length,
    settings,
  );

  const otherMutoonPool = allMutoon
    .filter((_, idx) => idx !== stageIdx)
    .flatMap((m) => m.quizzes);

  const selected = pickLessonQuizzes(
    currentMatn.quizzes,
    lessonIndex,
    settings,
    counts.baseTargetCount,
  );

  const trophyCycle: readonly MatnQuestionMode[] = ["mcq", "fill_blank", "reorder", "write"];
  const blueprintKind = settings.lessonBlueprints[lessonIndex]?.kind ?? "write";

  const lessonItems: BuiltLessonQuestion[] = selected.map((quiz, itemIdx) => {
    const distractors = pickMcqDistractors(
      quiz,
      currentMatn.quizzes,
      otherMutoonPool,
      lessonIndex * 97 + itemIdx * 13,
    );

    const explicitType = normalizeQuizType(quiz.type);
    let desired: MatnQuestionMode;
    if (explicitType) {
      desired = explicitType;
    } else if (lessonIndex === trophyIdx || blueprintKind === "trophy") {
      desired = trophyCycle[itemIdx % trophyCycle.length];
    } else if (blueprintKind === "write") {
      desired = "write";
    } else {
      desired = blueprintKind;
    }

    const resolvedType = resolveLessonMode(
      desired,
      quiz,
      distractors.length,
      settings.reorderMaxWords,
    );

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

  const pickedSurprises: BuiltLessonQuestion[] = pickSurpriseQuizzes(
    earlierPool,
    progressByQuizId,
    counts.surpriseCount,
    now,
    settings.passThreshold,
  ).map((quiz, sIdx) => {
    const distractors = pickMcqDistractors(
      quiz,
      allMutoon.find((m) => m.id === quiz.matnId)?.quizzes ?? [],
      allMutoon.filter((m) => m.id !== quiz.matnId).flatMap((m) => m.quizzes),
      701 + sIdx * 19,
    );
    const explicitSurpriseType = normalizeQuizType(quiz.type);
    const desired: MatnQuestionMode =
      explicitSurpriseType ??
      (lessonIndex === trophyIdx && sIdx === 0 ? "mcq" : "fill_blank");
    const resolvedType = resolveLessonMode(
      desired,
      quiz,
      distractors.length,
      settings.reorderMaxWords,
    );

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
  passThreshold = STAGE_PASS_THRESHOLD,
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
        } else if (p.lapses > 0 || p.bestScore < passThreshold) {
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