import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  type QuizProgressDTO,
  buildStreakDTO,
  serializeQuizProgress,
} from "@/lib/matn-srs";
import MatnQuizTaker from "@/components/matn/MatnQuizTaker";

export const dynamic = "force-dynamic";

export default async function DailyMatnReviewPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/auth/login");

  const now = new Date();
  const [allQuizzes, progressRows, streakRow] = await Promise.all([
    prisma.matnQuiz.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        matnId: true,
        question: true,
        correctAnswer: true,
        type: true,
        options: true,
        matn: { select: { title: true } },
      },
    }),
    prisma.matnQuizProgress.findMany({ where: { userId } }),
    prisma.userStudyStreak.findUnique({ where: { userId } }),
  ]);

  const initialProgress: Record<string, QuizProgressDTO> = {};
  for (const row of progressRows) {
    initialProgress[row.quizId] = serializeQuizProgress(row, now);
  }

  const dueQuizzes = allQuizzes
    .filter((q) => {
      const p = initialProgress[q.id];
      return p && p.reviewCount > 0 && p.isDue;
    })
    .sort((a, b) => {
      const ta = new Date(initialProgress[a.id].nextReviewAt).getTime();
      const tb = new Date(initialProgress[b.id].nextReviewAt).getTime();
      return ta - tb;
    });

  const strugglingQuizzes = allQuizzes.filter((q) => {
    const p = initialProgress[q.id];
    return p && p.reviewCount > 0 && !p.isDue && p.masteryLevel === 0;
  });

  const unseenQuizzes = allQuizzes.filter((q) => !initialProgress[q.id]);

  // Prioritize up to 15 due items; if fewer than 6 are due, top up with weak/unseen items.
  const selected = [...dueQuizzes.slice(0, 15)];
  const usedIds = new Set(selected.map((q) => q.id));

  if (selected.length < 6) {
    for (const q of strugglingQuizzes) {
      if (selected.length >= 10) break;
      if (!usedIds.has(q.id)) {
        selected.push(q);
        usedIds.add(q.id);
      }
    }
    for (const q of unseenQuizzes) {
      if (selected.length >= 8) break;
      if (!usedIds.has(q.id)) {
        selected.push(q);
        usedIds.add(q.id);
      }
    }
  }

  const finalPool = selected.length > 0 ? selected : allQuizzes.slice(0, 8);
  const formattedQuizzes = finalPool.map((q) => ({
    id: q.id,
    matnId: q.matnId,
    matnTitle: q.matn.title,
    question: q.question,
    correctAnswer: q.correctAnswer,
    type: q.type,
    options: q.options,
  }));

  const initialStreak = buildStreakDTO(streakRow, now);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <Link
        href="/dashboard/mutoon"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-emerald-600 dark:text-gray-400 dark:hover:text-emerald-400"
      >
        <ArrowRight size={16} />
        رجوع إلى المتون
      </Link>

      <div className="mt-3 rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/90 to-teal-50/60 p-5 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-gray-900">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
            <Sparkles size={22} />
          </span>
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-white sm:text-xl">
              مراجعة اليوم الذكية
            </h1>
            <p className="mt-1 text-sm leading-6 text-gray-600 dark:text-gray-300">
              {dueQuizzes.length > 0
                ? `لديك ${dueQuizzes.length} ${dueQuizzes.length === 1 ? "مقطع مستحق" : "مقاطع مستحقّة"} للمراجعة من متونك اليوم.`
                : "لا توجد مقاطع متأخرة حاليًا! هذه جلسة تثبيت خفيفة لتقوية حفظك والحفاظ على سلسلتك."}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6">
        {formattedQuizzes.length === 0 ? (
          <div className="rounded-2xl border border-gray-200/60 bg-white p-10 text-center dark:border-gray-800/60 dark:bg-gray-900">
            <CheckCircle2 size={36} className="mx-auto text-emerald-500" />
            <p className="mt-3 font-bold text-gray-900 dark:text-white">
              لا توجد أسئلة جاهزة للمراجعة حاليًا
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              عد لاحقًا أو اختر متنًا جديدًا من قائمة المتون.
            </p>
          </div>
        ) : (
          <MatnQuizTaker
            title="جلسة المراجعة اليومية"
            quizzes={formattedQuizzes}
            initialProgress={initialProgress}
            initialStreak={initialStreak}
            isDailyReview
            showMatnBadge
          />
        )}
      </div>
    </div>
  );
}