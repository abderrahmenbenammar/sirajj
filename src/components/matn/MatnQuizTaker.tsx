"use client";

import { HelpCircle } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import type { QuizProgressDTO, StreakDTO } from "@/lib/matn-srs";
import MatnQuizForm from "@/components/MatnQuizForm";

export type MatnQuizItem = {
  id: string;
  matnId?: string;
  matnTitle?: string;
  question: string;
  correctAnswer: string;
  type?: string | null;
  options?: unknown;
};

export default function MatnQuizTaker({
  title,
  matnId,
  quizzes,
  initialProgress,
  initialStreak,
  isDailyReview,
  showMatnBadge,
}: {
  title?: string;
  matnId?: string;
  quizzes: MatnQuizItem[];
  initialProgress?: Record<string, QuizProgressDTO>;
  initialStreak?: StreakDTO | null;
  isDailyReview?: boolean;
  showMatnBadge?: boolean;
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
          {t("سيضيف المشرف أسئلة التسميع لهذا المتن قريبًا", "Recitation questions for this matn are coming soon")}
        </p>
      </div>
    );
  }

  return (
    <MatnQuizForm
      title={title}
      matnId={matnId}
      questions={quizzes}
      initialProgress={initialProgress}
      initialStreak={initialStreak}
      isDailyReview={isDailyReview}
      showMatnBadge={showMatnBadge}
    />
  );
}