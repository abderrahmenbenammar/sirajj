"use client";

import { useLang } from "@/lib/lang-context";
import type { MatnQuizType } from "@/actions/matn-actions";

export const MATN_QUIZ_TYPES: readonly MatnQuizType[] = [
  "write",
  "reorder",
  "fill_blank",
  "mcq",
  "voice",
];

export type SurpriseVoiceQuizItem = {
  id: string;
  question: string;
  correctAnswer: string;
};

export type SurpriseVoiceSource = {
  stageNumber: number;
  stageTitle: string;
  quizzes: SurpriseVoiceQuizItem[];
};

export function pickSurpriseVoiceQuiz(
  candidates: SurpriseVoiceQuizItem[],
  existing: { question: string; correctAnswer: string }[],
  preferredId?: string,
): SurpriseVoiceQuizItem | null {
  if (candidates.length === 0) return null;
  if (preferredId) {
    const exact = candidates.find((c) => c.id === preferredId);
    if (exact) return exact;
  }
  const existingKeys = new Set(
    existing.map((q) => `${q.question.trim()}\n${q.correctAnswer.trim()}`),
  );
  return (
    candidates.find((c) => !existingKeys.has(`${c.question.trim()}\n${c.correctAnswer.trim()}`)) ??
    candidates[0]
  );
}

export function isMatnQuizType(value: unknown): value is MatnQuizType {
  return typeof value === "string" && (MATN_QUIZ_TYPES as readonly string[]).includes(value);
}

/** "line1\nline2" -> ["line1", "line2"] (trimmed, empty lines dropped). */
export function parseOptionsText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Stored JSON options -> textarea text. */
export function optionsToText(options: unknown): string {
  if (!Array.isArray(options)) return "";
  return options.filter((option): option is string => typeof option === "string").join("\n");
}

type Props = {
  idPrefix: string;
  type: MatnQuizType;
  onTypeChange: (type: MatnQuizType) => void;
  optionsText: string;
  onOptionsTextChange: (text: string) => void;
  disabled?: boolean;
  surpriseSource?: SurpriseVoiceSource | null;
  isSurpriseSelected?: boolean;
  selectedSurpriseId?: string | null;
  onSurpriseSelect?: () => void;
  onSurprisePick?: (quizId: string) => void;
};

/**
 * Question-type selector shared by the create/edit quiz forms.
 * The mcq option list is edited as one option per line; the other
 * structured types derive everything from the correct text.
 */
export default function QuizTypeFields({
  idPrefix,
  type,
  onTypeChange,
  optionsText,
  onOptionsTextChange,
  disabled = false,
  surpriseSource = null,
  isSurpriseSelected = false,
  selectedSurpriseId = null,
  onSurpriseSelect,
  onSurprisePick,
}: Props) {
  const { t } = useLang();

  return (
    <div>
      <label
        htmlFor={`${idPrefix}-type`}
        className="mb-1 mt-2 block text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        {t("نوع السؤال", "Question type")}
      </label>
      <select
        id={`${idPrefix}-type`}
        value={isSurpriseSelected ? "surprise" : type}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          if (next === "surprise") {
            onSurpriseSelect?.();
            return;
          }
          onTypeChange(next as MatnQuizType);
        }}
        className="admin-input"
      >
        <option value="write">{t("كتابة حرة (إجابة نصية)", "Free writing (text answer)")}</option>
        <option value="reorder">{t("رتّب الكلمات", "Reorder the words")}</option>
        <option value="fill_blank">{t("كلمات ناقصة", "Fill in the blanks")}</option>
        <option value="mcq">{t("اختيار من متعدد", "Multiple choice")}</option>
        <option value="voice">{t("جواب صوتي", "Voice answer")}</option>
        {onSurpriseSelect && (
          <option value="surprise">{t("سؤال مباغت", "Surprise question")}</option>
        )}
      </select>

      {isSurpriseSelected && surpriseSource && (
        <div className="mt-2 rounded-lg border border-amber-300/70 bg-amber-50/70 p-2.5 text-sm dark:border-amber-700/60 dark:bg-amber-950/30">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            {t(
              `تم جلب السؤال تلقائيًا من المرحلة ${surpriseSource.stageNumber} («${surpriseSource.stageTitle}»)، وسيُحفظ كجواب صوتي.`,
              `Auto-filled from stage ${surpriseSource.stageNumber} ("${surpriseSource.stageTitle}"); will be saved as a voice answer.`,
            )}
          </p>
          {surpriseSource.quizzes.length > 1 && onSurprisePick && (
            <div className="mt-2">
              <label
                htmlFor={`${idPrefix}-surprise-pick`}
                className="mb-1 block text-xs font-medium text-amber-900 dark:text-amber-200"
              >
                {t(
                  `اختيار سؤال صوتي آخر من المرحلة السابقة (${surpriseSource.quizzes.length}):`,
                  `Choose another voice question from the previous stage (${surpriseSource.quizzes.length}):`,
                )}
              </label>
              <select
                id={`${idPrefix}-surprise-pick`}
                value={selectedSurpriseId ?? surpriseSource.quizzes[0]?.id ?? ""}
                disabled={disabled}
                onChange={(event) => onSurprisePick(event.target.value)}
                className="admin-input"
              >
                {surpriseSource.quizzes.map((sq, i) => (
                  <option key={sq.id} value={sq.id}>
                    {`${i + 1}. ${sq.question}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {type === "mcq" && !isSurpriseSelected && (
        <>
          <label
            htmlFor={`${idPrefix}-options`}
            className="mb-1 mt-2 block text-sm font-medium text-gray-700 dark:text-gray-300"
          >
            {t("الخيارات — خيار واحد في كل سطر", "Options — one per line")}
          </label>
          <textarea
            id={`${idPrefix}-options`}
            rows={4}
            maxLength={4000}
            value={optionsText}
            disabled={disabled}
            onChange={(event) => onOptionsTextChange(event.target.value)}
            placeholder={t(
              "الخيار الأول\nالخيار الثاني\nالخيار الثالث\nالخيار الرابع",
              "First option\nSecond option\nThird option\nFourth option",
            )}
            className="admin-input"
          />
          <p className="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-400">
            {t(
              "يفضَّل أن تكون الإجابة الصحيحة واحدة من الخيارات؛ إن غابت تُضاف تلقائيًا.",
              "The correct answer should be one of the options; it is added automatically if missing.",
            )}
          </p>
        </>
      )}

      {type === "reorder" && !isSurpriseSelected && (
        <p className="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-400">
          {t(
            "ستُعرض كلمات النص الصحيح مبعثرة، والطالب يرتّبها بنقر.",
            "The words of the correct text will be shown scrambled; students tap them in order.",
          )}
        </p>
      )}

      {type === "fill_blank" && !isSurpriseSelected && (
        <p className="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-400">
          {t(
            "ستُحذف كلمات مفتاحية من النص تلقائيًا ليكملها الطالب.",
            "Key words will be automatically removed from the text for students to complete.",
          )}
        </p>
      )}

      {type === "voice" && !isSurpriseSelected && (
        <p className="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-400">
          {t(
            "سيظهر زر ميكروفون للطالب يضغط عليه مطولًا للتسميع، ويرفع إصبعه عند الانتهاء.",
            "Students see a microphone button they press and hold to recite, releasing when finished.",
          )}
        </p>
      )}
    </div>
  );
}
