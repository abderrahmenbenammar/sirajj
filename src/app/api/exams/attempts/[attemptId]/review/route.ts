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
    const p = prisma as any;

    const attempt = await p.examAttempt?.findUnique?.({
      where: { id: attemptId },
      include: {
        exam: {
          select: { id: true, titleAr: true, titleEn: true, totalPoints: true, passingScore: true },
        },
        answers: { orderBy: { questionOrder: "asc" } },
      },
    });

    if (!attempt) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (attempt.userId !== user.id && user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return NextResponse.json({
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitleAr: attempt.exam?.titleAr ?? "",
      examTitleEn: attempt.exam?.titleEn ?? "",
      attemptNumber: attempt.attemptNumber,
      score: attempt.score,
      totalPoints: attempt.totalPoints ?? attempt.exam?.totalPoints ?? 0,
      scorePercentage: attempt.scorePercentage,
      passed: attempt.passed,
      submittedAt: attempt.submittedAt ?? attempt.createdAt,
      review: Array.isArray(attempt.answers) ? attempt.answers : [],
    });
  } catch (err) {
    console.error("GET attempt review error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}