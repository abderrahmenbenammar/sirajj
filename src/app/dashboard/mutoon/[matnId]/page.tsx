import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, BookOpen, CheckCircle2, Clock } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  type QuizProgressDTO,
  buildStreakDTO,
  computeStrengthPercent,
  serializeQuizProgress,
} from "@/lib/matn-srs";
import MatnQuizTaker from "@/components/matn/MatnQuizTaker";

export const dynamic = "force-dynamic";

export default async function MatnDetailPage({
  params,
}: {
  params: Promise<{ matnId: string }>;
}) {
  const { matnId } = await params;
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const now = new Date();

  const [matn, progressRows, streakRow] = await Promise.all([
    prisma.matn.findUnique({
      where: { id: matnId },
      select: {
        id: true,
        title: true,
        description: true,
        quizzes: {
          orderBy: { createdAt: "asc" },
          select: { id: true, question: true, correctAnswer: true, type: true, options: true },
        },
      },
    }),
    userId
      ? prisma.matnQuizProgress.findMany({
          where: { userId, matnId },
        })
      : Promise.resolve([]),
    userId
      ? prisma.userStudyStreak.findUnique({ where: { userId } })
      : Promise.resolve(null),
  ]);

  if (!matn) notFound();

  const initialProgress: Record<string, QuizProgressDTO> = {};
  let dueCount = 0;
  let masteredCount = 0;
  let strengthSum = 0;

  for (const row of progressRows) {
    const dto = serializeQuizProgress(row, now);
    initialProgress[row.quizId] = dto;
    if (row.reviewCount > 0) {
      strengthSum += computeStrengthPercent(row, now);
      if (dto.isDue) dueCount += 1;
      if (dto.masteryLevel >= 3 && !dto.isDue) masteredCount += 1;
    }
  }

  const avgStrength =
    matn.quizzes.length > 0 ? Math.round(strengthSum / matn.quizzes.length) : 0;
  const initialStreak = userId ? buildStreakDTO(streakRow, now) : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <Link
        href="/dashboard/mutoon"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-emerald-600 dark:text-gray-400 dark:hover:text-emerald-400"
      >
        <ArrowRight size={16} />
        رجوع إلى المتون
      </Link>

      <div className="mt-3 rounded-2xl border border-gray-200/60 bg-white p-5 dark:border-gray-800/60 dark:bg-gray-900">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <BookOpen size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold text-gray-900 dark:text-white sm:text-xl">
              {matn.title}
            </h1>
            {matn.description && (
              <p className="mt-1 whitespace-pre-wrap break-words text-base leading-7 text-gray-500 dark:text-gray-400">
                {matn.description}
              </p>
            )}
            {userId && matn.quizzes.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  قوّة الحفظ: <span dir="ltr">{avgStrength}%</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                  <CheckCircle2 size={12} />
                  متقَن: {masteredCount}/{matn.quizzes.length}
                </span>
                {dueCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                    <Clock size={12} />
                    مستحق اليوم: {dueCount}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6">
        <MatnQuizTaker
          title={matn.title}
          matnId={matn.id}
          quizzes={matn.quizzes}
          initialProgress={initialProgress}
          initialStreak={initialStreak}
        />
      </div>
    </div>
  );
}