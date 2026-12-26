"use client";

import { HelpCircle } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import type { QuizProgressDTO, StreakDTO } from "@/lib/matn-srs";
import MatnQuizForm, {
  type MatnQuizQuestion,
  type NextStageDestination,
} from "@/components/MatnQuizForm";

export type MatnQuizItem = MatnQuizQuestion & {
  id: string;
};

export default function MatnQuizTaker({
  title,
  stageLabel,
  quizzes,
  initialProgress,
  initialStreak,
  nextDestination,
  backHref,
  isAdminPreview,
  lessonMatnId,
  lessonIndex,
  strictLessonMode,
  isTrophyLesson,
  passThreshold,
  adaptiveInLessons,
  requireSessionPass,
}: {
  title?: string;
  stageLabel?: string;
  quizzes: MatnQuizItem[];
  initialProgress?: Record<string, QuizProgressDTO>;
  initialStreak?: StreakDTO | null;
  nextDestination?: NextStageDestination | null;
  backHref?: string;
  isAdminPreview?: boolean;
  lessonMatnId?: string;
  lessonIndex?: number;
  strictLessonMode?: boolean;
  isTrophyLesson?: boolean;
  passThreshold?: number;
  adaptiveInLessons?: boolean;
  requireSessionPass?: boolean;
}) {
  const { t } = useLang();

  if (quizzes.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-200/60 bg-white p-10 text-center dark:border-gray-800/60 dark:bg-gray-900">
        <HelpCircle size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
        <p className="mt-3 font-bold text-gray-900 dark:text-white">
          {t("لا توجد أسئلة بعد", "No questions yet")}
        </p>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {t("سيضيف المشرف أسئلة التسميع لهذه المرحلة قريبًا", "Questions for this stage are coming soon")}
        </p>
      </div>
    );
  }

  return (
    <MatnQuizForm
      title={title}
      stageLabel={stageLabel}
      questions={quizzes}
      initialProgress={initialProgress}
      initialStreak={initialStreak}
      nextDestination={nextDestination}
      backHref={backHref}
      isAdminPreview={isAdminPreview}
      lessonMatnId={lessonMatnId}
      lessonIndex={lessonIndex}
      strictLessonMode={strictLessonMode}
      isTrophyLesson={isTrophyLesson}
      passThreshold={passThreshold}
      adaptiveInLessons={adaptiveInLessons}
      requireSessionPass={requireSessionPass}
    />
  );
}