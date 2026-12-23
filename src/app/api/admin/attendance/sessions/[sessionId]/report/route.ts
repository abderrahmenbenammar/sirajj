import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { loadAttendanceReport } from "@/lib/attendance-report";

type Context = { params: Promise<{ sessionId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { sessionId } = await context.params;
  if (!UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: "معرّف الجلسة غير صالح." }, { status: 400 });
  }

  const report = await loadAttendanceReport(sessionId);
  if (!report) {
    return NextResponse.json({ error: "الجلسة غير موجودة." }, { status: 404 });
  }

  return NextResponse.json(report);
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