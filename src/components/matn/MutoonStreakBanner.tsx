"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import { ALLOWED_DAILY_GOALS, type StreakDTO } from "@/lib/matn-srs";

type MutoonStreakBannerProps = {
  initialStreak: StreakDTO;
  totalDueCount: number;
  totalMasteredCount: number;
  totalQuizCount: number;
};

export default function MutoonStreakBanner({
  initialStreak,
  totalDueCount,
  totalMasteredCount,
  totalQuizCount,
}: MutoonStreakBannerProps) {
  const { lang, t } = useLang();
  const [streak, setStreak] = useState<StreakDTO>(initialStreak);
  const [updatingGoal, setUpdatingGoal] = useState(false);

  const goalPct = Math.min(100, Math.round((streak.todayXp / Math.max(1, streak.dailyGoalXp)) * 100));
  const DirArrow = lang === "ar" ? ArrowLeft : ArrowRight;

  const updateDailyGoal = async (goalXp: number) => {
    if (updatingGoal || goalXp === streak.dailyGoalXp) return;
    setUpdatingGoal(true);
    try {
      const res = await fetch("/api/matn/review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyGoalXp: goalXp }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.streak) {
        setStreak(data.streak as StreakDTO);
      }
    } finally {
      setUpdatingGoal(false);
    }
  };

  return (
    <div className="mb-6 overflow-hidden rounded-3xl border border-emerald-200/70 bg-white shadow-sm dark:border-emerald-900/60 dark:bg-gray-900">
      <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[1.35fr_1fr] lg:items-center">
        {/* Streak + Daily Goal */}
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold ${
                streak.currentStreak > 0
                  ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-300"
                  : "border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
              }`}
            >
              <Flame size={16} className="shrink-0" />
              {t(`${streak.currentStreak} يوم متتالٍ`, `${streak.currentStreak} day streak`)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Zap size={14} className="shrink-0" />
              <span dir="ltr">{streak.totalXp} XP</span>
            </span>
            <span
              title={t("تجميد تلقائي للسلسلة مرة أسبوعيًا", "Weekly auto streak freeze")}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
            >
              <Shield size={13} />
              {t(`تجميد: ${streak.streakFreezeCount}`, `Freeze: ${streak.streakFreezeCount}`)}
            </span>
            {streak.longestStreak > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                <Trophy size={12} />
                {t(`الأطول: ${streak.longestStreak}`, `Best: ${streak.longestStreak}`)}
              </span>
            )}
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-sm font-semibold">
              <span className="inline-flex items-center gap-1.5 text-gray-800 dark:text-gray-200">
                <Target size={15} className="text-emerald-600 dark:text-emerald-400" />
                {streak.goalCompleted
                  ? t("أتممت هدف اليوم! أحسنت", "Daily goal completed!")
                  : t("هدفك اليومي في الحفظ", "Daily memorization goal")}
              </span>
              <span dir="ltr" className="text-gray-600 dark:text-gray-300">
                {streak.todayXp}/{streak.dailyGoalXp} XP
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  streak.goalCompleted
                    ? "bg-gradient-to-l from-emerald-500 to-teal-400"
                    : "bg-gradient-to-l from-amber-500 to-emerald-500"
                }`}
                style={{ width: `${goalPct}%` }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                {t("تعديل الهدف:", "Goal:")}
              </span>
              {ALLOWED_DAILY_GOALS.map((goal) => {
                const active = streak.dailyGoalXp === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    disabled={updatingGoal}
                    onClick={() => void updateDailyGoal(goal)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      active
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-gray-200 bg-white text-gray-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                    }`}
                  >
                    <span dir="ltr">{goal} XP</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Daily Review CTA + Quick Totals */}
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-teal-50/70 p-4 dark:border-emerald-900/70 dark:from-emerald-950/50 dark:to-gray-900">
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-gray-700 dark:text-gray-300">
            <span className="inline-flex items-center gap-1">
              <Clock size={13} className={totalDueCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-gray-400"} />
              {t(`مستحق اليوم: ${totalDueCount}`, `Due today: ${totalDueCount}`)}
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" />
              {t(`متقَن: ${totalMasteredCount}/${totalQuizCount}`, `Mastered: ${totalMasteredCount}/${totalQuizCount}`)}
            </span>
          </div>

          <Link
            href="/dashboard/mutoon/review"
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors ${
              totalDueCount > 0
                ? "bg-amber-500 hover:bg-amber-600"
                : "bg-emerald-600 hover:bg-emerald-700"
            }`}
          >
            <Sparkles size={16} />
            <span>
              {totalDueCount > 0
                ? t(`مراجعة اليوم (${totalDueCount} مقطع)`, `Start Daily Review (${totalDueCount})`)
                : t("جلسة تثبيت ذكية سريعة", "Quick Smart Practice")}
            </span>
            <DirArrow size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}