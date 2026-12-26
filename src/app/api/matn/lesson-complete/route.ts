import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildStreakDTO, computeUpdatedStreak } from "@/lib/matn-srs";
import { getMatnPathSettings } from "@/lib/matn-settings.server";
import {
  buildMatnStages,
  getLessonCounts,
  makeLessonKey,
  pickLessonQuizzes,
  type LessonProgressDTO,
} from "@/lib/matn-stages";

export const runtime = "nodejs";

const completeSchema = z.object({
  matnId: z.string().trim().min(1, "معرّف المرحلة مطلوب"),
  lessonIndex: z.number().int().min(0).max(7),
  score: z.number().min(0).max(100),
  passedAllQuestions: z.boolean(),
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { status: true, role: true },
    });
    if (user?.status !== "ACTIVE") {
      return NextResponse.json({ error: "الحساب غير نشط" }, { status: 403 });
    }

    const settings = await getMatnPathSettings();
    const isAdmin = user.role === "ADMIN";
    const bypassLock = isAdmin && settings.adminBypassLock;

    const raw = await request.json().catch(() => null);
    const parsed = completeSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" },
        { status: 400 },
      );
    }

    const { matnId, lessonIndex, score, passedAllQuestions } = parsed.data;
    if (lessonIndex >= settings.lessonsPerStage) {
      return NextResponse.json({ error: "رقم الدرس خارج نطاق المرحلة" }, { status: 400 });
    }

    const roundedScore = Math.min(100, Math.max(0, Math.round(score)));
    if (!passedAllQuestions || roundedScore < settings.passThreshold) {
      return NextResponse.json(
        { error: `يجب اجتياز جميع أسئلة الدرس بنسبة ${settings.passThreshold}% فأكثر لإتمامه` },
        { status: 400 },
      );
    }

    const [allMutoon, lessonRows, quizProgressRows] = await Promise.all([
      prisma.matn.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          title: true,
          description: true,
          quizzes: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              matnId: true,
              question: true,
              correctAnswer: true,
              lessonIndex: true,
              type: true,
              options: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.matnLessonProgress.findMany({ where: { userId } }),
      prisma.matnQuizProgress.findMany({
        where: { userId, matnId },
        select: { quizId: true, bestScore: true },
      }),
    ]);

    const stageIdx = allMutoon.findIndex((m) => m.id === matnId);
    if (stageIdx === -1) {
      return NextResponse.json({ error: "المرحلة غير موجودة" }, { status: 404 });
    }

    const currentMatn = allMutoon[stageIdx];
    if (currentMatn.quizzes.length === 0) {
      return NextResponse.json({ error: "لا توجد أسئلة في هذه المرحلة" }, { status: 400 });
    }

    const lessonProgressByKey: Record<string, LessonProgressDTO> = {};
    for (const row of lessonRows) {
      lessonProgressByKey[makeLessonKey(row.matnId, row.lessonIndex)] = {
        matnId: row.matnId,
        lessonIndex: row.lessonIndex,
        bestScore: row.bestScore,
        lastScore: row.lastScore,
        attempts: row.attempts,
        isCompleted: row.isCompleted,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      };
    }

    const stages = buildMatnStages(allMutoon, lessonProgressByKey, bypassLock, settings);
    const currentNode = stages[stageIdx]?.nodes[lessonIndex];
    if (!currentNode || (currentNode.status === "locked" && !bypassLock)) {
      return NextResponse.json(
        { error: "يجب إتمام الدرس السابق أولًا قبل فتح هذا الدرس" },
        { status: 403 },
      );
    }

    const bestByQuizId = new Map<string, number>();
    for (const qp of quizProgressRows) {
      bestByQuizId.set(qp.quizId, qp.bestScore);
    }

    const previousPoolCount = allMutoon
      .slice(0, stageIdx)
      .reduce((sum, m) => sum + m.quizzes.length, 0);
    const counts = getLessonCounts(
      currentMatn.quizzes.length,
      lessonIndex,
      previousPoolCount,
      settings,
    );
    const requiredQuizzes = pickLessonQuizzes(
      currentMatn.quizzes,
      lessonIndex,
      settings,
      counts.baseTargetCount,
    );
    const missingPass = requiredQuizzes.some(
      (q) => (bestByQuizId.get(q.id) ?? 0) < settings.passThreshold,
    );
    if (missingPass && !bypassLock) {
      return NextResponse.json(
        { error: `أكمل جميع أسئلة هذا الدرس بنسبة ${settings.passThreshold}% فأكثر أولًا` },
        { status: 400 },
      );
    }

    const trophyIdx = settings.lessonsPerStage - 1;
    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.matnLessonProgress.findUnique({
        where: { userId_matnId_lessonIndex: { userId, matnId, lessonIndex } },
      });

      const isFirstCompletion = !existing?.isCompleted;
      const saved = await tx.matnLessonProgress.upsert({
        where: { userId_matnId_lessonIndex: { userId, matnId, lessonIndex } },
        create: {
          userId,
          matnId,
          lessonIndex,
          bestScore: roundedScore,
          lastScore: roundedScore,
          attempts: 1,
          isCompleted: true,
          completedAt: now,
        },
        update: {
          bestScore: Math.max(existing?.bestScore ?? 0, roundedScore),
          lastScore: roundedScore,
          attempts: (existing?.attempts ?? 0) + 1,
          isCompleted: true,
          completedAt: existing?.completedAt ?? now,
        },
      });

      const bonusXp = isFirstCompletion
        ? lessonIndex === trophyIdx
          ? settings.trophyXp
          : settings.lessonXp
        : 0;

      const existingStreak = await tx.userStudyStreak.findUnique({ where: { userId } });
      let streakDTO = buildStreakDTO(existingStreak, now);

      if (bonusXp > 0) {
        const streakNext = computeUpdatedStreak(existingStreak, bonusXp, now);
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
        streakDTO = buildStreakDTO(savedStreak, now, streakNext.freezeUsedToday);
      }

      return {
        bonusXp,
        streak: streakDTO,
        lessonProgress: {
          matnId: saved.matnId,
          lessonIndex: saved.lessonIndex,
          bestScore: saved.bestScore,
          lastScore: saved.lastScore,
          attempts: saved.attempts,
          isCompleted: saved.isCompleted,
          completedAt: saved.completedAt ? saved.completedAt.toISOString() : null,
        } satisfies LessonProgressDTO,
      };
    });

    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${matnId}`);

    return NextResponse.json({ ok: true, unlockedNext: true, ...result });
  } catch (error) {
    console.error("MATN_LESSON_COMPLETE_ERROR:", error);
    return NextResponse.json({ error: "تعذر حفظ إتمام الدرس" }, { status: 500 });
  }
}