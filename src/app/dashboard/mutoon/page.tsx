import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  type QuizProgressDTO,
  buildStreakDTO,
  serializeQuizProgress,
} from "@/lib/matn-srs";
import { buildMatnStages } from "@/lib/matn-stages";
import MutoonStagePath from "@/components/matn/MutoonStagePath";

export const dynamic = "force-dynamic";

export default async function MutoonPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/auth/login");

  const isAdmin = session?.user?.role === "ADMIN";
  const now = new Date();

  const [mutoon, progressRows, streakRow] = await Promise.all([
    prisma.matn.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        description: true,
        quizzes: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            matnId: true,
            question: true,
            correctAnswer: true,
            type: true,
            options: true,
            createdAt: true,
          },
        },
      },
    }),
    prisma.matnQuizProgress.findMany({ where: { userId } }),
    prisma.userStudyStreak.findUnique({ where: { userId } }),
  ]);

  const progressByQuizId: Record<string, QuizProgressDTO> = {};
  for (const row of progressRows) {
    progressByQuizId[row.quizId] = serializeQuizProgress(row, now);
  }

  const stages = buildMatnStages(mutoon, progressByQuizId, isAdmin);
  const initialStreak = buildStreakDTO(streakRow, now);

  return (
    <MutoonStagePath
      stages={stages}
      initialStreak={initialStreak}
      isAdmin={isAdmin}
    />
  );
}