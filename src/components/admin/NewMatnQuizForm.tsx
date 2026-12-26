"use client";

import { useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import QuizTypeFields, {
  parseOptionsText,
  pickSurpriseVoiceQuiz,
  type SurpriseVoiceSource,
} from "@/components/admin/QuizTypeFields";
import { createMatnQuiz } from "@/actions/matn-actions";
import type { MatnQuizType } from "@/actions/matn-actions";

export default function NewMatnQuizForm({
  matnId,
  surpriseSource = null,
  existingQuizzes = [],
}: {
  matnId: string;
  surpriseSource?: SurpriseVoiceSource | null;
  existingQuizzes?: { question: string; correctAnswer: string }[];
}) {
  const { t } = useLang();
  const router = useRouter();
  const { dialog, notify } = useSirajMessage();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [correctAnswer, setCorrectAnswer] = useState("");
  const [quizType, setQuizType] = useState<MatnQuizType>("write");
  const [optionsText, setOptionsText] = useState("");
  const [isSurprise, setIsSurprise] = useState(false);
  const [selectedSurpriseId, setSelectedSurpriseId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();

  const applySurpriseQuiz = (quizId?: string) => {
    if (!surpriseSource) {
      notify(
        t("لا توجد مرحلة سابقة لجلب سؤال مباغت منها.", "No previous stage to pull a surprise question from."),
        "error",
      );
      return;
    }
    if (surpriseSource.quizzes.length === 0) {
      notify(
        t(
          `المرحلة السابقة («${surpriseSource.stageTitle}») لا تحتوي على أسئلة بجواب صوتي.`,
          `Previous stage ("${surpriseSource.stageTitle}") has no voice-answer questions.`,
        ),
        "error",
      );
      return;
    }
    const picked = pickSurpriseVoiceQuiz(surpriseSource.quizzes, existingQuizzes, quizId);
    if (!picked) return;
    setQuestion(picked.question);
    setCorrectAnswer(picked.correctAnswer);
    setQuizType("voice");
    setOptionsText("");
    setIsSurprise(true);
    setSelectedSurpriseId(picked.id);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting || isPending) return;
    setIsSubmitting(true);
    startTransition(async () => {
      try {
        const result = await createMatnQuiz({
          matnId,
          question,
          correctAnswer,
          type: quizType,
          options: quizType === "mcq" ? parseOptionsText(optionsText) : undefined,
        });
        if (result.ok) {
          notify(t("تمت إضافة السؤال", "Question added"), "success");
          setQuestion("");
          setCorrectAnswer("");
          setOptionsText("");
          setIsSurprise(false);
          setSelectedSurpriseId(null);
          setOpen(false);
          router.refresh();
        } else {
          notify(result.error, "error");
        }
      } catch (error) {
        console.error("ADMIN_CRUD_ERROR:", error);
        notify(t("تعذر حفظ السؤال، حاول مجددًا", "Could not save the question. Please try again."), "error");
      } finally {
        setIsSubmitting(false);
      }
    });
  };

  return (
    <div className="mt-3">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          <Plus size={14} />
          {t("إضافة سؤال تسميع", "Add a recitation question")}
        </button>
      ) : (
        <form
          onSubmit={submit}
          className="rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60"
        >
          <label htmlFor={`quiz-question-${matnId}`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("السؤال/المقطع", "Question / passage")}
          </label>
          <input
            id={`quiz-question-${matnId}`}
            required
            minLength={3}
            maxLength={500}
            value={question}
            disabled={isPending || isSubmitting}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t("مثال: ما القاعدة الثانية؟", "e.g. What is the second rule?")}
            className="admin-input"
          />
          <label htmlFor={`quiz-answer-${matnId}`} className="mb-1 mt-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("النص الصحيح", "Correct text")}
          </label>
          <textarea
            id={`quiz-answer-${matnId}`}
            required
            rows={3}
            maxLength={4000}
            value={correctAnswer}
            disabled={isPending || isSubmitting}
            onChange={(e) => setCorrectAnswer(e.target.value)}
            placeholder={t("النص الدقيق المطلوب حفظه", "The exact text to memorize")}
            className="admin-input"
          />
          <QuizTypeFields
            idPrefix={`quiz-new-${matnId}`}
            type={quizType}
            onTypeChange={(nextType) => {
              setIsSurprise(false);
              setSelectedSurpriseId(null);
              setQuizType(nextType);
            }}
            optionsText={optionsText}
            onOptionsTextChange={setOptionsText}
            disabled={isPending || isSubmitting}
            surpriseSource={surpriseSource}
            isSurpriseSelected={isSurprise}
            selectedSurpriseId={selectedSurpriseId}
            onSurpriseSelect={() => applySurpriseQuiz()}
            onSurprisePick={(quizId) => applySurpriseQuiz(quizId)}
          />
          <div className="mt-2 flex min-w-0 gap-2">
            <button type="submit" disabled={isPending || isSubmitting} className="admin-button w-auto px-5 disabled:opacity-50">
              {isPending || isSubmitting ? t("جارٍ الحفظ...", "Saving...") : t("حفظ السؤال", "Save question")}
            </button>
            <button
              type="button"
              disabled={isPending || isSubmitting}
              onClick={() => {
                setOpen(false);
                setIsSurprise(false);
                setSelectedSurpriseId(null);
              }}
              className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400"
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      )}
      <SirajDialog {...dialog} />
    </div>
  );
}
