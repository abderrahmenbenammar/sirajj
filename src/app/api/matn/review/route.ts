import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_DAILY_GOALS,
  buildStreakDTO,
  calculateNextSrs,
  computeUpdatedStreak,
  computeXpEarned,
  formatIntervalAr,
  formatIntervalEn,
  serializeQuizProgress,
} from "@/lib/matn-srs";

export const runtime = "nodejs";

const reviewSchema = z.object({
  quizId: z.string().trim().min(1, "معرّف السؤال مطلوب"),
  score: z.number().min(0).max(100),
  hintsUsed: z.number().int().min(0).max(10).optional().default(0),
  isRetryInSession: z.boolean().optional().default(false),
  comboCount: z.number().int().min(0).max(50).optional().default(0),
});

const goalSchema = z.object({
  dailyGoalXp: z.number().int().refine(
    (val) => (ALLOWED_DAILY_GOALS as readonly number[]).includes(val),
    "قيمة الهدف اليومي غير صالحة",
  ),
});

async function requireActiveUser() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 }) };
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true },
  });
  if (user?.status !== "ACTIVE") {
    return { error: NextResponse.json({ error: "الحساب غير نشط" }, { status: 403 }) };
  }
  return { userId };
}

export async function POST(request: Request) {
  try {
    const authResult = await requireActiveUser();
    if ("error" in authResult) return authResult.error;
    const { userId } = authResult;

    const raw = await request.json().catch(() => null);
    const parsed = reviewSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" },
        { status: 400 },
      );
    }

    const { quizId, score, hintsUsed, isRetryInSession, comboCount } = parsed.data;
    const quiz = await prisma.matnQuiz.findUnique({
      where: { id: quizId },
      select: { id: true, matnId: true },
    });
    if (!quiz) {
      return NextResponse.json({ error: "السؤال غير موجود" }, { status: 404 });
    }

    const now = new Date();
    const outcome = await prisma.$transaction(async (tx) => {
      const existingProgress = await tx.matnQuizProgress.findUnique({
        where: { userId_quizId: { userId, quizId: quiz.id } },
      });
      const existingStreak = await tx.userStudyStreak.findUnique({
        where: { userId },
      });

      const isDueReview =
        !existingProgress || existingProgress.nextReviewAt.getTime() <= now.getTime();
      const nextSrs = calculateNextSrs(existingProgress, {
        score,
        hintsUsed,
        isRetryInSession,
        now,
      });
      const xpEarned = computeXpEarned(score, isDueReview, isRetryInSession, comboCount);

      const savedProgress = await tx.matnQuizProgress.upsert({
        where: { userId_quizId: { userId, quizId: quiz.id } },
        create: {
          userId,
          matnId: quiz.matnId,
          quizId: quiz.id,
          easeFactor: nextSrs.easeFactor,
          intervalDays: nextSrs.intervalDays,
          repetitions: nextSrs.repetitions,
          lapses: nextSrs.lapses,
          reviewCount: nextSrs.reviewCount,
          correctCount: nextSrs.correctCount,
          lastScore: nextSrs.lastScore,
          bestScore: nextSrs.bestScore,
          masteryLevel: nextSrs.masteryLevel,
          nextReviewAt: nextSrs.nextReviewAt,
          lastReviewedAt: nextSrs.lastReviewedAt,
        },
        update: {
          matnId: quiz.matnId,
          easeFactor: nextSrs.easeFactor,
          intervalDays: nextSrs.intervalDays,
          repetitions: nextSrs.repetitions,
          lapses: nextSrs.lapses,
          reviewCount: nextSrs.reviewCount,
          correctCount: nextSrs.correctCount,
          lastScore: nextSrs.lastScore,
          bestScore: nextSrs.bestScore,
          masteryLevel: nextSrs.masteryLevel,
          nextReviewAt: nextSrs.nextReviewAt,
          lastReviewedAt: nextSrs.lastReviewedAt,
        },
      });

      const streakNext = computeUpdatedStreak(existingStreak, xpEarned, now);
      const savedStreak = await tx.userStudyStreak.upsert({
        where: { userId },
        create: {
          userId,
          currentStreak: streakNext.currentStreak,
          longestStreak: streakNext.longestStreak,
          totalXp: streakNext.totalXp,
          todayXp: streakNext.todayXp,
          dailyGoalXp: streakNext.dailyGoalXp,
          lastStudyDate: streakNext.lastStudyDate,
          streakFreezeCount: streakNext.streakFreezeCount,
          lastFreezeWeek: streakNext.lastFreezeWeek,
        },
        update: {
          currentStreak: streakNext.currentStreak,
          longestStreak: streakNext.longestStreak,
          totalXp: streakNext.totalXp,
          todayXp: streakNext.todayXp,
          dailyGoalXp: streakNext.dailyGoalXp,
          lastStudyDate: streakNext.lastStudyDate,
          streakFreezeCount: streakNext.streakFreezeCount,
          lastFreezeWeek: streakNext.lastFreezeWeek,
        },
      });

      return {
        xpEarned,
        progress: serializeQuizProgress(savedProgress, now),
        streak: buildStreakDTO(savedStreak, now, streakNext.freezeUsedToday),
        intervalLabelAr: formatIntervalAr(savedProgress.intervalDays, nextSrs.isPassed),
        intervalLabelEn: formatIntervalEn(savedProgress.intervalDays, nextSrs.isPassed),
      };
    });

    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${quiz.matnId}`);

    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    console.error("MATN_REVIEW_SAVE_ERROR:", error);
    return NextResponse.json({ error: "تعذر حفظ تقدّم الحفظ" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const authResult = await requireActiveUser();
    if ("error" in authResult) return authResult.error;
    const { userId } = authResult;

    const raw = await request.json().catch(() => null);
    const parsed = goalSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "قيمة غير صالحة" },
        { status: 400 },
      );
    }

    const now = new Date();
    const updated = await prisma.userStudyStreak.upsert({
      where: { userId },
      create: {
        userId,
        dailyGoalXp: parsed.data.dailyGoalXp,
      },
      update: {
        dailyGoalXp: parsed.data.dailyGoalXp,
      },
    });

    revalidatePath("/dashboard/mutoon");
    return NextResponse.json({ ok: true, streak: buildStreakDTO(updated, now) });
  } catch (error) {
    console.error("MATN_GOAL_UPDATE_ERROR:", error);
    return NextResponse.json({ error: "تعذر تحديث الهدف اليومي" }, { status: 500 });
  }
}