import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(request: Request) {
  const session = await auth();
  const studentId = session?.user?.id;
  if (!studentId) return NextResponse.json({ error: "غير مصرح" }, { status: 401, ...NO_STORE });

  const { searchParams } = new URL(request.url);
  const courseId = searchParams.get("courseId");
  if (courseId && !UUID_RE.test(courseId)) {
    return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404, ...NO_STORE });
  }

  const exams = await prisma.exam.findMany({
    where: courseId ? { courseId } : undefined,
    select: {
      id: true,
      courseId: true,
      lessonId: true,
      titleAr: true,
      titleEn: true,
      passingScorePercentage: true,
      maxAttempts: true,
      course: { select: { id: true, titleAr: true, titleEn: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (exams.length === 0) {
    return NextResponse.json([], NO_STORE);
  }

  const examIds = exams.map((exam) => exam.id);
  const [questionCounts, invalidRows, attempts] = await Promise.all([
    prisma.examQuestion.groupBy({
      by: ["examId"],
      where: { examId: { in: examIds } },
      _count: { _all: true },
    }),
    prisma.examQuestion.findMany({
      where: { examId: { in: examIds }, options: { none: { isCorrect: true } } },
      select: { examId: true },
      distinct: ["examId"],
    }),
    prisma.examAttempt.findMany({
      where: { examId: { in: examIds }, studentId },
      select: {
        id: true,
        examId: true,
        status: true,
        attemptNumber: true,
        score: true,
        scorePercentage: true,
      },
      orderBy: { attemptNumber: "desc" },
    }),
  ]);

  const countByExam = new Map<string, number>(
    questionCounts.map((row) => [row.examId, row._count._all])
  );
  const invalidExamIds = new Set(invalidRows.map((row) => row.examId));
  const attemptsByExam = new Map<string, typeof attempts>();
  for (const attempt of attempts) {
    const bucket = attemptsByExam.get(attempt.examId);
    if (bucket) bucket.push(attempt);
    else attemptsByExam.set(attempt.examId, [attempt]);
  }

  const items = exams.map((exam) => {
    const questionCount = countByExam.get(exam.id) ?? 0;
    const available = questionCount > 0 && !invalidExamIds.has(exam.id);
    const examAttempts = attemptsByExam.get(exam.id) ?? [];
    const completed = examAttempts.filter((a) => a.status === "completed");
    const inProgress = examAttempts.find((a) => a.status === "in_progress") ?? null;
    const last = completed[0] ?? null;
    const lastPct = last ? Number(last.scorePercentage) : 0;

    return {
      id: exam.id,
      courseId: exam.courseId,
      lessonId: exam.lessonId,
      courseTitleAr: exam.course.titleAr,
      courseTitleEn: exam.course.titleEn,
      titleAr: exam.titleAr,
      titleEn: exam.titleEn,
      passingScorePercentage: exam.passingScorePercentage,
      maxAttempts: exam.maxAttempts,
      questionCount,
      available,
      attemptsUsed: completed.length,
      attemptsLeft: Math.max(0, exam.maxAttempts - completed.length),
      inProgressAttemptId: inProgress?.id ?? null,
      lastResult: last
        ? {
            attemptId: last.id,
            attemptNumber: last.attemptNumber,
            score: Number(last.score),
            scorePercentage: lastPct,
            passed: lastPct >= exam.passingScorePercentage,
          }
        : null,
    };
  });

  return NextResponse.json(items, NO_STORE);
}