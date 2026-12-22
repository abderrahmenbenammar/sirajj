import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { attemptId } = await context.params;
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: {
          select: {
            id: true,
            titleAr: true,
            titleEn: true,
            passingScorePercentage: true,
            attendanceSessionId: true,
            attendanceSession: {
              select: {
                id: true,
                title: true,
                transcriptText: true,
                isOpen: true,
                expiresAt: true,
                createdAt: true,
                courseId: true,
                lessonId: true,
                standaloneExamId: true,
              },
            },
            questions: {
              orderBy: { orderIndex: "asc" },
              select: {
                id: true,
                points: true,
              },
            },
          },
        },
        answers: {
          include: {
            question: {
              include: {
                options: true,
              },
            },
            selectedOption: true,
          },
        },
      },
    });

    if (!attempt) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const role = String((session.user as { role?: string } | undefined)?.role || "").toUpperCase();
    const isAdmin = role === "ADMIN";
    if (attempt.studentId !== userId && !isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    let council = attempt.exam?.attendanceSession ?? null;
    if (!council && attempt.examId) {
      council = await prisma.attendanceSession.findFirst({
        where: { standaloneExamId: attempt.examId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          transcriptText: true,
          isOpen: true,
          expiresAt: true,
          createdAt: true,
          courseId: true,
          lessonId: true,
          standaloneExamId: true,
        },
      });
    }

    const totalPoints =
      attempt.exam?.questions?.reduce((acc, q) => acc + (q.points ?? 0), 0) ?? 0;

    const sortedAnswers = [...attempt.answers].sort(
      (a, b) => (a.question?.orderIndex ?? 0) - (b.question?.orderIndex ?? 0)
    );

    const review = sortedAnswers.map((ans) => {
      const correctOpt = ans.question?.options?.find((o) => o.isCorrect);
      return {
        questionId: ans.questionId,
        questionOrder: ans.question?.orderIndex ?? 0,
        questionTextAr: ans.question?.questionTextAr ?? "",
        questionTextEn: ans.question?.questionTextEn ?? "",
        selectedText: ans.selectedOption?.optionTextAr ?? null,
        correctText: correctOpt?.optionTextAr ?? null,
        isCorrect: ans.isCorrect,
        pointsEarned: ans.isCorrect ? (ans.question?.points ?? 1) : 0,
        maxPoints: ans.question?.points ?? 1,
      };
    });

    const scoreNum = Number(attempt.score ?? 0);
    const pctNum = Number(attempt.scorePercentage ?? 0);
    const passed = pctNum >= (attempt.exam?.passingScorePercentage ?? 60);

    return NextResponse.json({
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitleAr: attempt.exam?.titleAr ?? "",
      examTitleEn: attempt.exam?.titleEn ?? "",
      council,
      attemptNumber: attempt.attemptNumber,
      score: scoreNum,
      totalPoints,
      scorePercentage: pctNum,
      passed,
      submittedAt: attempt.submittedAt ?? attempt.createdAt,
      review,
    });
  } catch (err) {
    console.error("GET attempt review error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}