"use client";

import { Flame, Sparkles } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import { latinDigitsLocale } from "@/lib/format";
import type { DashboardLearningActivity } from "./types";
import SirajWidgetInstallBanner from "@/components/dashboard/SirajWidgetInstallBanner";

export default function StudentLearningActivityCard({
  activity,
}: {
  activity: DashboardLearningActivity;
}) {
  const { lang, t } = useLang();
  const numberFormat = new Intl.NumberFormat(latinDigitsLocale(lang === "ar" ? "ar" : "en"));
  const peak = Math.max(...activity.days.map((day) => day.count), 1);
  const chartDescription = t(
    `أكملت ${activity.completedThisWeek} درساً خلال آخر 7 أيام.`,
    `You completed ${activity.completedThisWeek} lessons in the last 7 days.`,
  );
  const chartAccessibleLabel = `${chartDescription} ${activity.days
    .map((day) => {
      const weekday = lang === "ar" ? day.weekdayAr : day.weekdayEn;
      return `${weekday}: ${numberFormat.format(day.count)}`;
    })
    .join(lang === "ar" ? "، " : ", ")}`;

  return (
    <section className="overflow-hidden rounded-3xl border border-gray-200/70 bg-white p-4 shadow-sm sm:p-6 dark:border-gray-800/70 dark:bg-gray-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            <Sparkles size={16} aria-hidden="true" />
            {t("رحلة التعلم", "Learning journey")}
          </div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">
            {t("نشاطك خلال الأسبوع", "Your weekly activity")}
          </h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{chartDescription}</p>
        </div>

        <div className="inline-flex shrink-0 self-start items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300 sm:px-3.5 sm:py-2.5">
          <Flame size={18} className="shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="whitespace-nowrap text-[15px] font-bold tabular-nums leading-tight sm:text-[18px]">
              {numberFormat.format(activity.currentStreak)} {t("أيام", "days")}
            </div>
            <div className="whitespace-nowrap text-[12px] leading-tight opacity-80 sm:text-[13px]">
              {t("سلسلة متتالية", "current streak")}
            </div>
          </div>
        </div>
      </div>

      <div
        role="img"
        aria-label={chartAccessibleLabel}
        className="mt-5 grid grid-cols-7 gap-1 sm:mt-6 sm:gap-3"
      >
        {activity.days.map((day) => {
          const weekday = lang === "ar" ? day.weekdayAr : day.weekdayEn;
          const mobileWeekday = lang === "ar" ? weekday.replace(/^ال/, "") : weekday.slice(0, 3);
          const height = day.count === 0 ? "0%" : `${Math.max(10, (day.count / peak) * 100)}%`;

          return (
            <div
              key={day.dateKey}
              title={`${weekday}: ${numberFormat.format(day.count)}`}
              aria-hidden="true"
              className="flex min-w-0 flex-col items-center gap-1.5 sm:gap-2"
            >
              <div className="flex h-20 w-full items-end justify-center rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:h-24 sm:p-1.5">
                <div
                  className="w-full rounded-lg bg-gradient-to-t from-emerald-700 to-emerald-400 transition-[height] duration-500"
                  style={{ height }}
                />
              </div>
              <span className="w-full max-w-full min-w-0 truncate text-center text-[11px] font-medium leading-tight text-gray-500 dark:text-gray-400 sm:text-[13px]">
                <span className="sm:hidden">{mobileWeekday}</span>
                <span className="hidden sm:inline">{weekday}</span>
              </span>
            </div>
          );
        })}
      </div>

      {activity.completedThisWeek === 0 && (
        <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
          {t("أكمل درساً اليوم لتبدأ سجل نشاطك.", "Complete a lesson today to start your activity record.")}
        </p>
      )}
      <SirajWidgetInstallBanner />
    </section>
  );
}
