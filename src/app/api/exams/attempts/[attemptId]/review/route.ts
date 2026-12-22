import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

async function resolveCurrentUser(req: Request) {
  const cookieStore = await cookies();
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  const token =
    cookieStore.get("session")?.value ||
    cookieStore.get("token")?.value ||
    cookieStore.get("auth_token")?.value ||
    bearer;

  if (!token) return null;

  const p = prisma as any;
  const sessionRecord =
    (await p.session?.findUnique?.({
      where: { token },
      include: { user: { select: { id: true, role: true } } },
    })) ??
    (await p.userSession?.findUnique?.({
      where: { token },
      include: { user: { select: { id: true, role: true } } },
    }));

  if (sessionRecord?.user) return sessionRecord.user;
  if (sessionRecord?.userId) return { id: sessionRecord.userId, role: sessionRecord.role ?? "USER" };
  return null;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const user = await resolveCurrentUser(req);
    if (!user?.id) {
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

    const isAdmin = String(user.role || "").toUpperCase() === "ADMIN";
    if (attempt.studentId !== user.id && !isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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