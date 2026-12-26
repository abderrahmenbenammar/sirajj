import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildStreakDTO } from "@/lib/matn-srs";
import { getMatnPathSettings } from "@/lib/matn-settings.server";
import {
  type LessonProgressDTO,
  buildMatnStages,
  makeLessonKey,
} from "@/lib/matn-stages";
import MutoonStagePath from "@/components/matn/MutoonStagePath";

export const dynamic = "force-dynamic";

export default async function MutoonPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/auth/login");

  const isAdmin = session?.user?.role === "ADMIN";
  const now = new Date();

  const [mutoon, lessonRows, streakRow, settings] = await Promise.all([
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
    prisma.userStudyStreak.findUnique({ where: { userId } }),
    getMatnPathSettings(),
  ]);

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

  const bypassLock = isAdmin && settings.adminBypassLock;
  const stages = buildMatnStages(mutoon, lessonProgressByKey, bypassLock, settings);
  const initialStreak = buildStreakDTO(streakRow, now);

  return (
    <MutoonStagePath
      stages={stages}
      initialStreak={initialStreak}
      isAdmin={isAdmin}
      settings={settings}
    />
  );
}