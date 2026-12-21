import { prisma } from "@/lib/prisma";

const SUB_EXAM_WEIGHT = 0.7;
const FINAL_EXAM_WEIGHT = 0.3;
const FINAL_EXAM_ID = "ba0343b3-d4a4-4de9-b5e8-756d880f67c5";

export interface PerExamScore {
  examId: string;
  totalPoints: number;
  approvedScore: number | null;
  approvedPercentage: number | null;
}

export interface FinalScore {
  percentage: number | null;
  earned: number;
  total: number;
  subExamsPercentage: number | null;
  finalExamPercentage: number | null;
  perExam: PerExamScore[];
}

export async function computeFinalScore(studentId: string, courseId: string): Promise<FinalScore> {
  const exams = await prisma.exam.findMany({
    where: { courseId },
    select: {
      id: true,
      lessonId: true,
      questions: { select: { points: true } },
      attempts: {
        where: { studentId, status: "completed" },
        select: { score: true, scorePercentage: true, attemptNumber: true },
        orderBy: [{ scorePercentage: "desc" }, { attemptNumber: "desc" }],
      },
    },
  });

  let earned = 0;
  let total = 0;
  const perExam: PerExamScore[] = [];
  const subPercentages: number[] = [];
  const finalPercentages: number[] = [];

  for (const exam of exams) {
    const examTotal = exam.questions.reduce((sum, q) => sum + q.points, 0);
    const approved = exam.attempts[0] ?? null;

    if (examTotal <= 0) {
      perExam.push({ examId: exam.id, totalPoints: 0, approvedScore: null, approvedPercentage: null });
      continue;
    }

    total += examTotal;
    const approvedScore = approved ? Number(approved.score) : null;
    const approvedPercentage = approved ? Number(approved.scorePercentage) : null;
    if (approvedScore !== null) earned += approvedScore;

    perExam.push({ examId: exam.id, totalPoints: examTotal, approvedScore, approvedPercentage });

    const effectivePct = approvedPercentage ?? 0;
    const isFinalExam = !exam.lessonId || exam.id === FINAL_EXAM_ID;
    if (isFinalExam) finalPercentages.push(effectivePct);
    else subPercentages.push(effectivePct);
  }

  const subAvg = subPercentages.length ? subPercentages.reduce((a, b) => a + b, 0) / subPercentages.length : null;
  const finalAvg = finalPercentages.length ? finalPercentages.reduce((a, b) => a + b, 0) / finalPercentages.length : null;

  let percentage: number | null = null;
  if (subAvg !== null && finalAvg !== null) {
    percentage = Math.round((subAvg * SUB_EXAM_WEIGHT + finalAvg * FINAL_EXAM_WEIGHT) * 100) / 100;
  } else if (finalAvg !== null) {
    percentage = Math.round(finalAvg * 100) / 100;
  } else if (subAvg !== null) {
    percentage = Math.round(subAvg * 100) / 100;
  }

  return {
    percentage,
    earned,
    total,
    subExamsPercentage: subAvg !== null ? Math.round(subAvg * 100) / 100 : null,
    finalExamPercentage: finalAvg !== null ? Math.round(finalAvg * 100) / 100 : null,
    perExam,
  };
}
