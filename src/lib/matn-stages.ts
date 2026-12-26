import { MATN_PASS_THRESHOLD, type QuizProgressDTO } from "@/lib/matn-srs";

export const STAGE_PASS_THRESHOLD = MATN_PASS_THRESHOLD;
export const NODE_CHUNK_SIZE = 4;

export type StageStatus = "locked" | "active" | "completed";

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

export type StageNodeDTO = {
  index: number;
  label: string;
  quizIds: string[];
  status: StageStatus;
  passedCount: number;
  totalCount: number;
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
  surprisePoolCount: number;
  nodes: StageNodeDTO[];
};

export function chunkMatnQuizzes<T>(quizzes: T[]): T[][] {
  if (quizzes.length === 0) return [];
  if (quizzes.length <= 5) return [quizzes];

  const chunks: T[][] = [];
  for (let i = 0; i < quizzes.length; i += NODE_CHUNK_SIZE) {
    chunks.push(quizzes.slice(i, i + NODE_CHUNK_SIZE));
  }

  // Avoid leaving a lonely 1-question node at the end of a stage.
  if (chunks.length >= 2 && chunks[chunks.length - 1].length === 1) {
    const tail = chunks.pop()!;
    chunks[chunks.length - 1] = [...chunks[chunks.length - 1], ...tail];
  }

  return chunks;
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
  progressByQuizId: Record<string, QuizProgressDTO | undefined>,
  isAdmin = false,
): MatnStageDTO[] {
  let prevStageComplete = true;
  let previousPoolCount = 0;

  return mutoon.map((matn, idx) => {
    const stageNumber = idx + 1;
    const chunks = chunkMatnQuizzes(matn.quizzes);
    const totalCount = matn.quizzes.length;
    const stagePassedCount = matn.quizzes.filter((q) =>
      isQuizPassed(q.id, progressByQuizId),
    ).length;

    const stageUnlocked = prevStageComplete || isAdmin;
    let prevNodeComplete = stageUnlocked;

    const nodes: StageNodeDTO[] = chunks.map((chunk, nodeIdx) => {
      const nodePassedCount = chunk.filter((q) =>
        isQuizPassed(q.id, progressByQuizId),
      ).length;
      const nodeCompleted = chunk.length > 0 && nodePassedCount === chunk.length;
      const nodeUnlocked = prevNodeComplete || isAdmin;

      let status: StageStatus;
      if (nodeCompleted) {
        status = "completed";
      } else if (nodeUnlocked) {
        status = "active";
      } else {
        status = "locked";
      }

      if (!nodeCompleted && !isAdmin) {
        prevNodeComplete = false;
      } else if (!nodeCompleted && isAdmin) {
        prevNodeComplete = true;
      } else {
        prevNodeComplete = true;
      }

      const label =
        chunks.length === 1
          ? `اختبار ${matn.title}`
          : nodeIdx === chunks.length - 1
            ? `التحدّي الختامي`
            : `الاختبار ${nodeIdx + 1}`;

      return {
        index: nodeIdx,
        label,
        quizIds: chunk.map((q) => q.id),
        status,
        passedCount: nodePassedCount,
        totalCount: chunk.length,
        surpriseCount: computeSurpriseCount(chunk.length, previousPoolCount),
      };
    });

    let stageStatus: StageStatus;
    if (totalCount === 0) {
      stageStatus = "locked";
    } else if (stagePassedCount === totalCount) {
      stageStatus = "completed";
    } else if (stageUnlocked) {
      stageStatus = "active";
    } else {
      stageStatus = "locked";
    }

    // Empty mutoon do not block unlocking later stages that contain quizzes.
    if (totalCount > 0) {
      prevStageComplete = prevStageComplete && stagePassedCount === totalCount;
    }

    const surprisePoolCount = previousPoolCount;
    previousPoolCount += totalCount;

    return {
      matnId: matn.id,
      stageNumber,
      title: matn.title,
      description: matn.description,
      status: stageStatus,
      passedCount: stagePassedCount,
      totalCount,
      surprisePoolCount,
      nodes,
    };
  });
}

export type SurpriseCandidate = StageQuizRow & {
  matnTitle: string;
};

/**
 * Picks surprise retention questions from earlier stages, prioritizing items
 * most at risk of being forgotten: overdue > struggling > oldest reviewed.
 */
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
      let bucket = 2; // never reviewed or steady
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
        // Tie-break unseen earlier questions consistently.
        bucket = 3;
        score = quiz.id.split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
      }

      return { quiz, bucket, score };
    })
    .sort((a, b) => a.bucket - b.bucket || a.score - b.score);

  const chosen: SurpriseCandidate[] = [];
  const usedMatnIds = new Set<string>();

  // First pass: prefer distinct earlier mutoon when picking 2+ surprises.
  for (const item of ranked) {
    if (chosen.length >= count) break;
    if (!usedMatnIds.has(item.quiz.matnId)) {
      chosen.push(item.quiz);
      usedMatnIds.add(item.quiz.matnId);
    }
  }

  // Second pass: fill remaining slots if earlier stages share a single matn.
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

/**
 * Weaves surprise questions into the middle/end of the current stage test so
 * the student always opens with a question from the current matn.
 */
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