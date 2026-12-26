import Link from "next/link";
import { BookOpen, CheckCircle2, Clock, HelpCircle, Sparkles } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildStreakDTO, computeStrengthPercent } from "@/lib/matn-srs";
import MutoonStreakBanner from "@/components/matn/MutoonStreakBanner";

export const dynamic = "force-dynamic";

export default async function MutoonPage() {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const now = new Date();

  const [mutoon, progressRows, streakRow] = await Promise.all([
    prisma.matn.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        description: true,
        quizzes: { select: { id: true } },
      },
    }),
    userId
      ? prisma.matnQuizProgress.findMany({
          where: { userId },
          select: {
            matnId: true,
            quizId: true,
            masteryLevel: true,
            intervalDays: true,
            nextReviewAt: true,
            reviewCount: true,
            lastScore: true,
          },
        })
      : Promise.resolve([]),
    userId
      ? prisma.userStudyStreak.findUnique({ where: { userId } })
      : Promise.resolve(null),
  ]);

  const progressByQuizId = new Map(progressRows.map((row) => [row.quizId, row]));

  let totalDueCount = 0;
  let totalMasteredCount = 0;
  let totalQuizCount = 0;

  const cards = mutoon.map((matn) => {
    const qCount = matn.quizzes.length;
    totalQuizCount += qCount;
    let dueCount = 0;
    let masteredCount = 0;
    let reviewedCount = 0;
    let strengthSum = 0;

    for (const q of matn.quizzes) {
      const p = progressByQuizId.get(q.id);
      if (!p || p.reviewCount <= 0) continue;
      reviewedCount += 1;
      strengthSum += computeStrengthPercent(p, now);
      if (p.nextReviewAt.getTime() <= now.getTime()) dueCount += 1;
      if (p.masteryLevel >= 3 && p.nextReviewAt.getTime() > now.getTime()) masteredCount += 1;
    }

    totalDueCount += dueCount;
    totalMasteredCount += masteredCount;

    const avgStrength = qCount > 0 ? Math.round(strengthSum / qCount) : 0;
    const status =
      qCount === 0
        ? "empty"
        : dueCount > 0
          ? "due"
          : masteredCount === qCount
            ? "mastered"
            : reviewedCount > 0
              ? "learning"
              : "new";

    return {
      ...matn,
      qCount,
      dueCount,
      masteredCount,
      reviewedCount,
      avgStrength,
      status,
    };
  });

  const streakDTO = buildStreakDTO(streakRow, now);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white sm:text-2xl">
          الحفظ والتسميع الذكي
        </h1>
        <p className="mt-1 text-base text-gray-500 dark:text-gray-400">
          مسار تحفيظ متدرّج بالتكرار المتباعد (SM-2) وإعادة تثبيت الأخطاء وتصحيح الذكاء الاصطناعي
        </p>
      </div>

      {userId && (
        <MutoonStreakBanner
          initialStreak={streakDTO}
          totalDueCount={totalDueCount}
          totalMasteredCount={totalMasteredCount}
          totalQuizCount={totalQuizCount}
        />
      )}

      {cards.length === 0 ? (
        <div className="rounded-2xl border border-gray-200/60 bg-white p-10 text-center dark:border-gray-800/60 dark:bg-gray-900">
          <BookOpen size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
          <p className="mt-3 font-bold text-gray-900 dark:text-white">لا توجد متون متاحة بعد</p>
          <p className="mt-1 text-base text-gray-500 dark:text-gray-400">
            عد لاحقًا، سيضيف المشرف نصوص الحفظ قريبًا
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((matn) => (
            <Link
              key={matn.id}
              href={`/dashboard/mutoon/${matn.id}`}
              className={`group flex flex-col rounded-2xl border bg-white p-5 transition-all hover:-translate-y-0.5 hover:shadow-lg dark:bg-gray-900 ${
                matn.status === "due"
                  ? "border-amber-300/80 hover:border-amber-400 dark:border-amber-800/70"
                  : matn.status === "mastered"
                    ? "border-emerald-300/80 hover:border-emerald-400 dark:border-emerald-800/70"
                    : "border-gray-200/60 hover:border-emerald-300 dark:border-gray-800/60 dark:hover:border-emerald-800"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl transition-colors ${
                    matn.status === "due"
                      ? "bg-amber-100 text-amber-700 group-hover:bg-amber-500 group-hover:text-white dark:bg-amber-950 dark:text-amber-300"
                      : "bg-emerald-100 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white dark:bg-emerald-950 dark:text-emerald-300"
                  }`}
                >
                  <BookOpen size={22} />
                </span>

                {matn.status === "due" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                    <Clock size={12} />
                    مستحق: {matn.dueCount}
                  </span>
                )}
                {matn.status === "mastered" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                    <CheckCircle2 size={12} />
                    متقَن
                  </span>
                )}
                {matn.status === "learning" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    <Sparkles size={12} />
                    قيد الحفظ
                  </span>
                )}
              </div>

              <span className="mt-3 block text-lg font-bold text-gray-900 dark:text-white">
                {matn.title}
              </span>
              {matn.description && (
                <span className="mt-1 line-clamp-2 block text-sm leading-6 text-gray-500 dark:text-gray-400">
                  {matn.description}
                </span>
              )}

              {matn.qCount > 0 && userId && (
                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-gray-400">
                    <span>قوّة الحفظ</span>
                    <span dir="ltr">{matn.avgStrength}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        matn.status === "due" ? "bg-amber-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${matn.avgStrength}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-auto pt-4 flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                  <HelpCircle size={13} />
                  {matn.qCount} {matn.qCount === 1 ? "سؤال" : "أسئلة"}
                </span>
                <span
                  className={
                    matn.status === "due"
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400"
                  }
                >
                  {matn.status === "due"
                    ? "راجع المستحق ←"
                    : matn.status === "learning"
                      ? "أكمل الحفظ ←"
                      : matn.status === "mastered"
                        ? "تقوية سريعة ←"
                        : "ابدأ الآن ←"}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}