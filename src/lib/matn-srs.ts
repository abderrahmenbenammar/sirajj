export const MATN_PASS_THRESHOLD = 85;
export const DEFAULT_DAILY_GOAL_XP = 50;
export const ALLOWED_DAILY_GOALS = [30, 50, 100, 150] as const;
export const DEFAULT_STUDY_TIMEZONE = "Africa/Algiers";

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_SOON_MS = 10 * 60 * 1000;
const MAX_INTERVAL_DAYS = 180;

export type MatnQuestionMode = "write" | "reorder" | "fill_blank" | "mcq" | "voice";
export type SrsQuality = 0 | 1 | 2 | 3 | 4 | 5;

export interface SrsState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  reviewCount: number;
  correctCount: number;
  lastScore: number;
  bestScore: number;
  masteryLevel: number;
}

export interface QuizProgressDTO extends SrsState {
  quizId: string;
  matnId: string;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  isDue: boolean;
  strengthPercent: number;
}

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  totalXp: number;
  todayXp: number;
  dailyGoalXp: number;
  lastStudyDate: string | null;
  streakFreezeCount: number;
  lastFreezeWeek: string | null;
}

export interface StreakDTO {
  currentStreak: number;
  longestStreak: number;
  totalXp: number;
  todayXp: number;
  dailyGoalXp: number;
  lastStudyDate: string | null;
  streakFreezeCount: number;
  studiedToday: boolean;
  freezeUsedToday: boolean;
  goalCompleted: boolean;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

export function scoreToQuality(
  rawScore: number,
  hintsUsed = 0,
  isRetryInSession = false,
): SrsQuality {
  const score = clampScore(rawScore);
  if (score < 50) return 1;
  if (score < MATN_PASS_THRESHOLD) return 2;
  if (isRetryInSession || hintsUsed > 0) return 3;
  if (score >= 98) return 5;
  if (score >= 92) return 4;
  return 3;
}

export function computeMasteryLevel(
  intervalDays: number,
  repetitions: number,
  lastScore: number,
): number {
  if (repetitions <= 0 || lastScore < MATN_PASS_THRESHOLD) return 0;
  if (intervalDays >= 30) return 5;
  if (intervalDays >= 14) return 4;
  if (intervalDays >= 7) return 3;
  if (intervalDays >= 3) return 2;
  return 1;
}

export function calculateNextSrs(
  prev: Partial<SrsState> | null | undefined,
  input: {
    score: number;
    hintsUsed?: number;
    isRetryInSession?: boolean;
    now?: Date;
  },
): SrsState & {
  quality: SrsQuality;
  isPassed: boolean;
  nextReviewAt: Date;
  lastReviewedAt: Date;
} {
  const now = input.now ?? new Date();
  const score = clampScore(input.score);
  const hintsUsed = Math.max(0, Math.floor(input.hintsUsed ?? 0));
  const isRetryInSession = Boolean(input.isRetryInSession);
  const quality = scoreToQuality(score, hintsUsed, isRetryInSession);
  const isPassed = score >= MATN_PASS_THRESHOLD;

  const prevEase = typeof prev?.easeFactor === "number" && Number.isFinite(prev.easeFactor)
    ? Math.max(1.3, prev.easeFactor)
    : 2.5;
  const prevInterval = Math.max(0, Math.floor(prev?.intervalDays ?? 0));
  const prevReps = Math.max(0, Math.floor(prev?.repetitions ?? 0));
  const prevLapses = Math.max(0, Math.floor(prev?.lapses ?? 0));
  const prevReviewCount = Math.max(0, Math.floor(prev?.reviewCount ?? 0));
  const prevCorrectCount = Math.max(0, Math.floor(prev?.correctCount ?? 0));
  const prevBestScore = clampScore(prev?.bestScore ?? 0);

  let easeFactor = prevEase;
  let intervalDays = 0;
  let repetitions = prevReps;
  let lapses = prevLapses;
  let nextReviewAt: Date;

  if (quality < 3) {
    // Missed / weak recall: reset interval and schedule quickly for reinforcement.
    repetitions = 0;
    lapses = prevLapses + 1;
    intervalDays = 0;
    easeFactor = Math.max(1.3, round2(prevEase - 0.2));
    nextReviewAt = new Date(now.getTime() + RETRY_SOON_MS);
  } else {
    // Standard SM-2 ease adjustment clamped at 1.3.
    const delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
    easeFactor = Math.max(1.3, round2(prevEase + delta));

    if (prevReps === 0) {
      intervalDays = quality === 5 ? 2 : 1;
    } else if (prevReps === 1) {
      intervalDays = quality === 3 ? 3 : 6;
    } else {
      const scaled = Math.round(prevInterval * easeFactor);
      intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(prevInterval + 1, scaled));
    }

    repetitions = prevReps + 1;
    nextReviewAt = new Date(now.getTime() + intervalDays * DAY_MS);
  }

  const reviewCount = prevReviewCount + 1;
  const correctCount = prevCorrectCount + (isPassed ? 1 : 0);
  const bestScore = Math.max(prevBestScore, score);
  const masteryLevel = computeMasteryLevel(intervalDays, repetitions, score);

  return {
    quality,
    isPassed,
    easeFactor,
    intervalDays,
    repetitions,
    lapses,
    reviewCount,
    correctCount,
    lastScore: score,
    bestScore,
    masteryLevel,
    nextReviewAt,
    lastReviewedAt: now,
  };
}

export function computeXpEarned(
  rawScore: number,
  isDueReview: boolean,
  isRetryInSession: boolean,
  comboCount = 0,
): number {
  const score = clampScore(rawScore);
  if (score < MATN_PASS_THRESHOLD) return 2;
  const base = isRetryInSession ? 6 : score >= 98 ? 15 : score >= 92 ? 12 : 10;
  const dueBonus = isDueReview && !isRetryInSession ? 5 : 0;
  const comboBonus = Math.min(5, Math.max(0, Math.floor(comboCount) - 1));
  return base + dueBonus + comboBonus;
}

export function getStudyDateKey(date: Date, timeZone = DEFAULT_STUDY_TIMEZONE): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function parseDateKeyUtc(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
}

export function diffDateKeys(fromKey: string, toKey: string): number {
  const ms = parseDateKeyUtc(toKey).getTime() - parseDateKeyUtc(fromKey).getTime();
  return Math.round(ms / DAY_MS);
}

/** ISO week key (e.g. "2026-W52") computed purely in UTC from YYYY-MM-DD. */
export function getIsoWeekKey(dateKey: string): string {
  const date = parseDateKeyUtc(dateKey);
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / DAY_MS) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function computeUpdatedStreak(
  prev: Partial<StreakState> | null | undefined,
  xpEarned: number,
  now = new Date(),
): StreakState & { freezeUsedToday: boolean } {
  const todayKey = getStudyDateKey(now);
  const weekKey = getIsoWeekKey(todayKey);
  const safeXp = Math.max(0, Math.round(xpEarned));

  const prevCurrent = Math.max(0, Math.floor(prev?.currentStreak ?? 0));
  const prevLongest = Math.max(0, Math.floor(prev?.longestStreak ?? 0));
  const prevTotalXp = Math.max(0, Math.floor(prev?.totalXp ?? 0));
  const prevTodayXp = Math.max(0, Math.floor(prev?.todayXp ?? 0));
  const dailyGoalXp = Math.max(10, Math.floor(prev?.dailyGoalXp ?? DEFAULT_DAILY_GOAL_XP));
  const lastStudyDate = prev?.lastStudyDate ?? null;
  let streakFreezeCount = Math.max(0, Math.floor(prev?.streakFreezeCount ?? 1));
  const lastFreezeWeek = prev?.lastFreezeWeek ?? null;

  // Weekly automatic refill: every new ISO week grants at least 1 freeze.
  if (lastFreezeWeek !== weekKey && streakFreezeCount < 1) {
    streakFreezeCount = 1;
  }

  let currentStreak = prevCurrent;
  let todayXp = prevTodayXp;
  let freezeUsedToday = false;

  if (lastStudyDate === todayKey) {
    todayXp = prevTodayXp + safeXp;
    if (currentStreak === 0) currentStreak = 1;
  } else {
    const gap = lastStudyDate ? diffDateKeys(lastStudyDate, todayKey) : null;
    if (gap === 1) {
      currentStreak = prevCurrent + 1;
    } else if (gap === 2 && streakFreezeCount > 0 && prevCurrent > 0) {
      streakFreezeCount -= 1;
      freezeUsedToday = true;
      currentStreak = prevCurrent + 1;
    } else {
      currentStreak = 1;
    }
    todayXp = safeXp;
  }

  const longestStreak = Math.max(prevLongest, currentStreak);
  const totalXp = prevTotalXp + safeXp;

  return {
    currentStreak,
    longestStreak,
    totalXp,
    todayXp,
    dailyGoalXp,
    lastStudyDate: todayKey,
    streakFreezeCount,
    lastFreezeWeek: weekKey,
    freezeUsedToday,
  };
}

/** Honest display state when reading streak before the student studies today. */
export function buildStreakDTO(
  row: Partial<StreakState> | null | undefined,
  now = new Date(),
  freezeUsedToday = false,
): StreakDTO {
  const todayKey = getStudyDateKey(now);
  const weekKey = getIsoWeekKey(todayKey);
  const lastStudyDate = row?.lastStudyDate ?? null;
  const studiedToday = lastStudyDate === todayKey;
  const rawStreak = Math.max(0, Math.floor(row?.currentStreak ?? 0));
  const longestStreak = Math.max(0, Math.floor(row?.longestStreak ?? 0));
  const totalXp = Math.max(0, Math.floor(row?.totalXp ?? 0));
  const dailyGoalXp = Math.max(10, Math.floor(row?.dailyGoalXp ?? DEFAULT_DAILY_GOAL_XP));
  const rawFreeze = Math.max(0, Math.floor(row?.streakFreezeCount ?? 1));
  const streakFreezeCount =
    row?.lastFreezeWeek !== weekKey && rawFreeze < 1 ? 1 : rawFreeze;

  let currentStreak = 0;
  if (studiedToday) {
    currentStreak = rawStreak;
  } else if (lastStudyDate) {
    const gap = diffDateKeys(lastStudyDate, todayKey);
    if (gap === 1 || (gap === 2 && streakFreezeCount > 0)) {
      currentStreak = rawStreak;
    }
  }

  const todayXp = studiedToday ? Math.max(0, Math.floor(row?.todayXp ?? 0)) : 0;

  return {
    currentStreak,
    longestStreak,
    totalXp,
    todayXp,
    dailyGoalXp,
    lastStudyDate,
    streakFreezeCount,
    studiedToday,
    freezeUsedToday,
    goalCompleted: todayXp >= dailyGoalXp,
  };
}

/** Visual 0-100 memory strength that gently decays when a review becomes overdue. */
export function computeStrengthPercent(
  progress: {
    masteryLevel: number;
    intervalDays: number;
    nextReviewAt: Date | string;
    reviewCount: number;
    lastScore: number;
  } | null | undefined,
  now = new Date(),
): number {
  if (!progress || progress.reviewCount <= 0) return 0;
  if (progress.masteryLevel <= 0) return Math.min(35, Math.round(progress.lastScore * 0.4));

  const base = Math.min(100, 30 + progress.masteryLevel * 14);
  const dueMs = new Date(progress.nextReviewAt).getTime();
  if (now.getTime() <= dueMs) return base;

  const overdueDays = (now.getTime() - dueMs) / DAY_MS;
  const halfLife = Math.max(2, progress.intervalDays || 1);
  const decayFactor = Math.exp(-overdueDays / (halfLife * 1.5));
  return Math.max(15, Math.round(base * decayFactor));
}

export function serializeQuizProgress(
  row: SrsState & {
    quizId: string;
    matnId: string;
    nextReviewAt: Date;
    lastReviewedAt: Date | null;
  },
  now = new Date(),
): QuizProgressDTO {
  return {
    quizId: row.quizId,
    matnId: row.matnId,
    easeFactor: row.easeFactor,
    intervalDays: row.intervalDays,
    repetitions: row.repetitions,
    lapses: row.lapses,
    reviewCount: row.reviewCount,
    correctCount: row.correctCount,
    lastScore: row.lastScore,
    bestScore: row.bestScore,
    masteryLevel: row.masteryLevel,
    nextReviewAt: row.nextReviewAt.toISOString(),
    lastReviewedAt: row.lastReviewedAt ? row.lastReviewedAt.toISOString() : null,
    isDue: row.nextReviewAt.getTime() <= now.getTime(),
    strengthPercent: computeStrengthPercent(row, now),
  };
}

/**
 * Adaptive difficulty selection:
 * - Struggling item (lapses >= 2, mastery 0) gets gentle scaffolding (write -> fill_blank).
 * - Strong item (mastery >= 3) escalates passive modes (mcq/reorder -> fill_blank, mastery >= 4 -> write).
 * - Voice recitation stays voice so students keep practicing oral recall.
 */
export function selectAdaptiveMode(
  baseType: MatnQuestionMode,
  progress: { masteryLevel: number; lapses: number; reviewCount: number } | null | undefined,
  wordCount: number,
  adaptiveEnabled = true,
): MatnQuestionMode {
  if (!adaptiveEnabled || !progress || progress.reviewCount === 0) return baseType;
  if (baseType === "voice") return "voice";

  if (progress.masteryLevel === 0 && progress.lapses >= 2 && baseType === "write" && wordCount >= 2) {
    return "fill_blank";
  }

  if (progress.masteryLevel >= 4 && (baseType === "mcq" || baseType === "reorder" || baseType === "fill_blank")) {
    return "write";
  }

  if (progress.masteryLevel >= 3 && (baseType === "mcq" || baseType === "reorder") && wordCount >= 2) {
    return "fill_blank";
  }

  return baseType;
}

/**
 * Prioritizes session order:
 * 0) Overdue reviews (oldest due first)
 * 1) Struggling items seen before (mastery 0)
 * 2) Unseen new items (preserving author order)
 * 3) Mastered items not due yet (soonest due first)
 */
export function sortQuizIdsForStudy<T extends { id: string }>(
  items: T[],
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
  now = new Date(),
): T[] {
  const nowMs = now.getTime();
  return items
    .map((item, originalIndex) => {
      const p = progressByQuizId[item.id];
      let bucket = 2; // unseen
      let tieBreak = originalIndex;
      if (p && p.reviewCount > 0) {
        const dueMs = new Date(p.nextReviewAt).getTime();
        if (dueMs <= nowMs) {
          bucket = 0;
          tieBreak = dueMs;
        } else if (p.masteryLevel === 0) {
          bucket = 1;
          tieBreak = -p.lapses;
        } else {
          bucket = 3;
          tieBreak = dueMs;
        }
      }
      return { item, bucket, tieBreak, originalIndex };
    })
    .sort((a, b) => a.bucket - b.bucket || a.tieBreak - b.tieBreak || a.originalIndex - b.originalIndex)
    .map((entry) => entry.item);
}

export function formatIntervalAr(intervalDays: number, isPassed: boolean): string {
  if (!isPassed || intervalDays <= 0) return "مراجعة خلال دقائق";
  if (intervalDays === 1) return "مراجعة غدًا";
  if (intervalDays === 2) return "مراجعة بعد يومين";
  if (intervalDays <= 10) return `مراجعة بعد ${intervalDays} أيام`;
  return `مراجعة بعد ${intervalDays} يومًا`;
}

export function formatIntervalEn(intervalDays: number, isPassed: boolean): string {
  if (!isPassed || intervalDays <= 0) return "Review in a few minutes";
  if (intervalDays === 1) return "Review tomorrow";
  return `Review in ${intervalDays} days`;
}