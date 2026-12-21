import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";

type Context = { params: Promise<{ sessionId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { sessionId } = await context.params;
  if (!UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: "معرّف الجلسة غير صالح." }, { status: 400 });
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: {
      course: { select: { id: true, titleAr: true } },
      records: {
        orderBy: { verifiedAt: "asc" },
        include: {
          student: { select: { id: true, fullName: true, email: true } },
        },
      },
    },
  });

  if (!session) {
    return NextResponse.json({ error: "الجلسة غير موجودة." }, { status: 404 });
  }

  let exam: {
    id: string;
    titleAr: string;
    passingScorePercentage: number;
    maxAttempts: number;
    questions: Array<{
      id: string;
      orderIndex: number;
      questionTextAr: string;
      points: number;
      options: Array<{ id: string; optionTextAr: string; isCorrect: boolean }>;
    }>;
  } | null = null;

  let attempts: Array<{
    id: string;
    studentId: string;
    attemptNumber: number;
    score: unknown;
    scorePercentage: unknown;
    status: string;
    startedAt: Date;
    submittedAt: Date | null;
    answers: Array<{
      id: string;
      questionId: string;
      selectedOptionId: string;
      isCorrect: boolean;
      selectedOption: { id: string; optionTextAr: string; isCorrect: boolean };
    }>;
  }> = [];

  if (session.standaloneExamId) {
    const foundExam = await prisma.exam.findUnique({
      where: { id: session.standaloneExamId },
      select: {
        id: true,
        titleAr: true,
        passingScorePercentage: true,
        maxAttempts: true,
        questions: {
          orderBy: { orderIndex: "asc" },
          select: {
            id: true,
            orderIndex: true,
            questionTextAr: true,
            points: true,
            options: {
              select: { id: true, optionTextAr: true, isCorrect: true },
            },
          },
        },
      },
    });

    if (foundExam) {
      exam = foundExam;
      attempts = await prisma.examAttempt.findMany({
        where: { examId: foundExam.id },
        orderBy: [{ studentId: "asc" }, { attemptNumber: "desc" }],
        include: {
          answers: {
            include: {
              selectedOption: {
                select: { id: true, optionTextAr: true, isCorrect: true },
              },
            },
          },
        },
      });
    }
  }

  const totalPoints = exam
    ? exam.questions.reduce((acc, q) => acc + (q.points || 1), 0)
    : 0;

  return NextResponse.json({
    session: {
      id: session.id,
      title: session.title,
      courseTitleAr: session.course.titleAr,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      isOpen: session.isOpen,
      standaloneExamId: session.standaloneExamId,
    },
    exam: exam
      ? {
          id: exam.id,
          titleAr: exam.titleAr,
          passingScorePercentage: exam.passingScorePercentage,
          maxAttempts: exam.maxAttempts,
          totalPoints,
          questions: exam.questions,
        }
      : null,
    records: session.records.map((r) => {
      const studentAttempts = attempts.filter((a) => a.studentId === r.studentId);
      const latestAttempt = studentAttempts[0] ?? null;
      return {
        id: r.id,
        studentId: r.studentId,
        fullName: r.student.fullName,
        email: r.student.email,
        status: r.status,
        method: r.method,
        verifiedAt: r.verifiedAt,
        latestAttempt: latestAttempt
          ? {
              id: latestAttempt.id,
              attemptNumber: latestAttempt.attemptNumber,
              score: Number(latestAttempt.score),
              scorePercentage: Number(latestAttempt.scorePercentage),
              status: latestAttempt.status,
              startedAt: latestAttempt.startedAt,
              submittedAt: latestAttempt.submittedAt,
              answers: latestAttempt.answers.map((a) => ({
                id: a.id,
                questionId: a.questionId,
                selectedOptionId: a.selectedOptionId,
                selectedOptionTextAr: a.selectedOption.optionTextAr,
                isCorrect: a.isCorrect,
              })),
            }
          : null,
      };
    }),
  });
}

export async function PATCH(request: Request, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { sessionId } = await context.params;
  if (!UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: "معرّف الجلسة غير صالح." }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    attemptId?: string;
    updates?: Array<{ answerId: string; isCorrect: boolean }>;
  };

  if (!body.attemptId || !UUID_RE.test(body.attemptId) || !Array.isArray(body.updates)) {
    return NextResponse.json({ error: "بيانات التحديث غير صالحة." }, { status: 400 });
  }

  await prisma.$transaction(async (tx) => {
    for (const u of body.updates!) {
      if (UUID_RE.test(u.answerId)) {
        await tx.examAttemptAnswer.update({
          where: { id: u.answerId },
          data: { isCorrect: Boolean(u.isCorrect) },
        });
      }
    }

    const attempt = await tx.examAttempt.findUnique({
      where: { id: body.attemptId! },
      include: {
        exam: { include: { questions: { select: { id: true, points: true } } } },
        answers: { select: { questionId: true, isCorrect: true } },
      },
    });

    if (attempt) {
      const pointsMap = new Map(attempt.exam.questions.map((q) => [q.id, q.points || 1]));
      const totalPoints = attempt.exam.questions.reduce((acc, q) => acc + (q.points || 1), 0);
      const earned = attempt.answers.reduce(
        (acc, a) => acc + (a.isCorrect ? (pointsMap.get(a.questionId) ?? 1) : 0),
        0
      );
      const pct = totalPoints > 0 ? Math.round((earned / totalPoints) * 10000) / 100 : 0;

      await tx.examAttempt.update({
        where: { id: attempt.id },
        data: {
          score: earned,
          scorePercentage: pct,
        },
      });
    }
  });

  return NextResponse.json({ ok: true });
}