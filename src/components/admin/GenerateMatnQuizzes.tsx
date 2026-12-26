"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Save, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  countAnswerWords,
  formatLessonsCountAr,
  formatQuestionsCountAr,
  getActiveLessonQuizTypes,
  getStageQuestionTargets,
  type MatnPathSettingsDTO,
} from "@/lib/matn-settings";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import {
  isMatnQuizType,
  MATN_QUIZ_TYPES,
  optionsToText,
  parseOptionsText,
} from "@/components/admin/QuizTypeFields";
import { saveMatnQuizzes } from "@/actions/matn-actions";
import type { MatnQuizType } from "@/actions/matn-actions";

type DraftQuestion = {
  uid: string;
  question: string;
  type: MatnQuizType;
  answer: string;
  optionsText: string;
};

const MIN_TEXT_LENGTH = 50;
const BASE_COUNT_OPTIONS = [3, 4, 5, 6, 8, 10, 12, 16, 20];
const TYPE_OPTIONS: { value: MatnQuizType; ar: string; en: string }[] = [
  { value: "write", ar: "كتابة حرة", en: "Free writing" },
  { value: "reorder", ar: "ترتيب الكلمات", en: "Word reorder" },
  { value: "fill_blank", ar: "إكمال الفراغات", en: "Fill in the blanks" },
  { value: "mcq", ar: "اختيار من متعدد", en: "Multiple choice" },
  { value: "voice", ar: "جواب صوتي", en: "Voice answer" },
];

type Mode = "generate" | "save" | null;

function sameTypeSet(a: readonly MatnQuizType[], b: readonly MatnQuizType[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

function clampCount(value: number, min = 1, max = 20): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function pickRecommendedCount(
  settings: MatnPathSettingsDTO,
  existingQuizCount: number,
  activeTypesLength: number,
): number {
  const { minRequired, recommendedPool } = getStageQuestionTargets(settings);
  const floor = Math.max(1, activeTypesLength);
  if (existingQuizCount === 0) {
    return clampCount(Math.max(floor, recommendedPool));
  }
  if (existingQuizCount < minRequired) {
    return clampCount(Math.max(floor, minRequired - existingQuizCount));
  }
  if (existingQuizCount < recommendedPool) {
    return clampCount(Math.max(floor, recommendedPool - existingQuizCount));
  }
  return clampCount(Math.max(floor, Math.min(minRequired, 12)));
}

export default function GenerateMatnQuizzes({
  matnId,
  initialText,
  existingQuizCount = 0,
  pathSettings = DEFAULT_MATN_PATH_SETTINGS,
}: {
  matnId: string;
  initialText?: string;
  existingQuizCount?: number;
  pathSettings?: MatnPathSettingsDTO;
}) {
  const { t } = useLang();
  const router = useRouter();
  const { dialog, notify } = useSirajMessage();

  const activePathTypes = useMemo(
    () => getActiveLessonQuizTypes(pathSettings),
    [pathSettings],
  );
  const stageTargets = useMemo(
    () => getStageQuestionTargets(pathSettings),
    [pathSettings],
  );
  const defaultRecommendedCount = useMemo(
    () => pickRecommendedCount(pathSettings, existingQuizCount, activePathTypes.length),
    [pathSettings, existingQuizCount, activePathTypes.length],
  );

  const countOptions = useMemo(() => {
    const deficitToMin = Math.max(0, stageTargets.minRequired - existingQuizCount);
    const deficitToRec = Math.max(0, stageTargets.recommendedPool - existingQuizCount);
    const candidates = [
      ...BASE_COUNT_OPTIONS,
      stageTargets.minRequired,
      stageTargets.recommendedPool,
      defaultRecommendedCount,
      deficitToMin,
      deficitToRec,
    ].filter((n) => n >= 1 && n <= 20);
    return Array.from(new Set(candidates)).sort((a, b) => a - b);
  }, [stageTargets, existingQuizCount, defaultRecommendedCount]);

  const [open, setOpen] = useState(false);
  const [fullText, setFullText] = useState(initialText ?? "");
  const [count, setCount] = useState<number>(() => defaultRecommendedCount);
  const [selectedTypes, setSelectedTypes] = useState<MatnQuizType[]>(() => [...activePathTypes]);
  const [drafts, setDrafts] = useState<DraftQuestion[]>([]);
  const [mode, setMode] = useState<Mode>(null);
  const [isPending, startTransition] = useTransition();
  const generatingRef = useRef(false);

  const matchesPathTypes = useMemo(
    () => sameTypeSet(selectedTypes, activePathTypes),
    [selectedTypes, activePathTypes],
  );
  const isSyncedWithPath = matchesPathTypes && count === defaultRecommendedCount;
  const deficit = Math.max(0, stageTargets.minRequired - existingQuizCount);

  const syncWithPathSettings = () => {
    setSelectedTypes([...activePathTypes]);
    setCount(defaultRecommendedCount);
  };

  const getTypeUsageBadge = (
    type: MatnQuizType,
  ): { label: string; className: string } => {
    if (type === "voice") {
      if (stageTargets.hasVoiceLesson) {
        return {
          label: t("مفعّل بالمسار", "Active in path"),
          className:
            "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300",
        };
      }
      if (stageTargets.hasWriteLesson) {
        return {
          label: t("ضمن الكتابة الحرة", "Inside write lessons"),
          className:
            "bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300",
        };
      }
      return {
        label: t("غير مستخدم حاليًا", "Not used currently"),
        className:
          "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
      };
    }

    if (activePathTypes.includes(type)) {
      return {
        label: t("مفعّل بالمسار", "Active in path"),
        className:
          "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300",
      };
    }

    return {
      label: t("غير مستخدم حاليًا", "Not used currently"),
      className:
        "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
    };
  };

  const formatCountOptionLabel = (option: number): string => {
    const tags: string[] = [];
    if (existingQuizCount === 0 && option === stageTargets.recommendedPool) {
      tags.push(t("موصى به للتنوّع", "recommended"));
    } else if (existingQuizCount > 0 && option === defaultRecommendedCount) {
      tags.push(t("موصى به للمتن", "recommended"));
    }
    if (option === stageTargets.minRequired && option !== stageTargets.recommendedPool) {
      tags.push(t("الحد الأدنى للمرحلة", "stage minimum"));
    }
    return tags.length > 0 ? `${option} (${tags.join(" · ")})` : String(option);
  };

  const getDraftWarnings = (draft: DraftQuestion): string[] => {
    const warnings: string[] = [];
    const wc = countAnswerWords(draft.answer);

    if (draft.type === "reorder") {
      if (wc < 3) {
        warnings.push(
          t(
            `أقل من 3 كلمات (${wc}) — سيتحوّل تلقائيًا إلى ${wc >= 2 ? "ملء الفراغات" : "اختيار من متعدد/كتابة"}`,
            `Fewer than 3 words (${wc}) — auto-falls back when displayed`,
          ),
        );
      } else if (wc > pathSettings.reorderMaxWords) {
        warnings.push(
          t(
            `يتجاوز حد الترتيب الحالي (${wc}/${pathSettings.reorderMaxWords} كلمة) — سيتحوّل تلقائيًا إلى ملء الفراغات`,
            `Exceeds reorder limit (${wc}/${pathSettings.reorderMaxWords} words) — auto-falls back to fill blank`,
          ),
        );
      }
    } else if (draft.type === "fill_blank" && wc < 2) {
      warnings.push(
        t(
          "أقل من كلمتين — سيتحوّل تلقائيًا إلى نمط آخر عند العرض",
          "Fewer than 2 words — auto-falls back when displayed",
        ),
      );
    } else if (draft.type === "mcq") {
      const optCount = parseOptionsText(draft.optionsText).length;
      if (optCount < 3) {
        warnings.push(
          t(
            `عدد الخيارات ${optCount} فقط — يُفضّل 4 خيارات واضحة`,
            `Only ${optCount} options — 4 clear options recommended`,
          ),
        );
      }
    } else if (draft.type === "voice" && !stageTargets.hasVoiceLesson) {
      warnings.push(
        stageTargets.hasWriteLesson
          ? t(
              "سيُعرض صوتيًا ضمن دروس الكتابة الحرة فقط (لا يوجد درس صوتي مستقل)",
              "Plays as voice inside free-writing lessons only",
            )
          : t(
              "لا يوجد درس صوتي أو كتابة حرة في إعدادات المسار الحالية",
              "No voice or write lesson in current path settings",
            ),
      );
    }

    if (
      draft.type !== "reorder" &&
      stageTargets.hasReorderLesson &&
      wc > pathSettings.reorderMaxWords
    ) {
      warnings.push(
        t(
          `أطول من حد الترتيب (${pathSettings.reorderMaxWords} كلمة) — سيُعرض كملء فراغات عند تدويره في درس الترتيب`,
          `Longer than reorder limit (${pathSettings.reorderMaxWords} words) — converts to fill blank in reorder lessons`,
        ),
      );
    }

    return warnings;
  };

  const generate = () => {
    if (generatingRef.current) return;
    if (
      fullText.trim().length < MIN_TEXT_LENGTH ||
      selectedTypes.length === 0 ||
      count < selectedTypes.length ||
      isPending
    ) {
      return;
    }
    generatingRef.current = true;
    setMode("generate");
    startTransition(async () => {
      try {
        const res = await fetch("/api/admin/generate-matn-quizzes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matnId, fullText, questionCount: count, selectedTypes }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const serverError = typeof data?.error === "string" ? data.error : "";
          const details = typeof data?.details === "string" ? data.details.trim() : "";
          notify(
            serverError
              ? details
                ? `${serverError} — ${details.slice(0, 180)}`
                : serverError
              : t("تعذر توليد الأسئلة، حاول مجددًا", "Could not generate questions, try again"),
            "error",
          );
          return;
        }
        const items: unknown[] = Array.isArray(data?.questions) ? data.questions : [];
        const next: DraftQuestion[] = [];
        for (const raw of items) {
          const q = raw as { question?: unknown; type?: unknown; answer?: unknown; options?: unknown };
          const question = typeof q.question === "string" ? q.question.trim() : "";
          const answer = typeof q.answer === "string" ? q.answer.trim() : "";
          if (!question || !answer) continue;
          next.push({
            uid: crypto.randomUUID(),
            question,
            type: isMatnQuizType(q.type) ? q.type : "write",
            answer,
            optionsText: Array.isArray(q.options) ? optionsToText(q.options) : "",
          });
        }
        if (next.length === 0) {
          notify(
            t("لم يُرجع النموذج أسئلة صالحة، حاول مجددًا", "The model returned no valid questions, try again"),
            "error",
          );
          return;
        }
        setDrafts(next);
      } catch {
        notify(t("تعذر الاتصال بالخادم", "Could not reach the server"), "error");
      } finally {
        generatingRef.current = false;
        setMode(null);
      }
    });
  };

  const saveAll = () => {
    if (drafts.length === 0 || isPending) return;
    setMode("save");
    startTransition(async () => {
      try {
        const result = await saveMatnQuizzes({
          matnId,
          questions: drafts.map((draft) => ({
            question: draft.question,
            correctAnswer: draft.answer,
            type: draft.type,
            options: draft.type === "mcq" ? parseOptionsText(draft.optionsText) : undefined,
          })),
        });
        if (!result.ok) {
          notify(result.error, "error");
          return;
        }
        notify(
          result.skipped > 0
            ? t(
                `تم حفظ ${result.created} سؤالًا (تم تجاهل ${result.skipped} مكررًا)`,
                `Saved ${result.created} questions (${result.skipped} duplicates skipped)`,
              )
            : t(`تم حفظ ${result.created} سؤالًا`, `Saved ${result.created} questions`),
          "success",
        );
        setDrafts([]);
        setFullText("");
        setOpen(false);
        router.refresh();
      } finally {
        setMode(null);
      }
    });
  };

  const updateDraft = (uid: string, patch: Partial<DraftQuestion>) => {
    setDrafts((prev) => prev.map((draft) => (draft.uid === uid ? { ...draft, ...patch } : draft)));
  };

  const removeDraft = (uid: string) => {
    setDrafts((prev) => prev.filter((draft) => draft.uid !== uid));
  };

  const changeType = (draft: DraftQuestion, type: MatnQuizType) => {
    const patch: Partial<DraftQuestion> = { type };
    if (type === "mcq" && !draft.optionsText.trim()) patch.optionsText = draft.answer;
    updateDraft(draft.uid, patch);
  };

  return (
    <div className="mt-4">
      <SirajDialog {...dialog} />

      {!open ? (
        <button
          type="button"
          onClick={() => {
            syncWithPathSettings();
            setOpen(true);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-violet-600 hover:text-violet-700 dark:text-violet-400 dark:hover:text-violet-300"
        >
          <Wand2 size={14} />
          {t("إنشاء الأسئلة تلقائيًا بالذكاء الاصطناعي 🪄", "Auto-generate questions with AI 🪄")}
        </button>
      ) : (
        <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-4 dark:border-violet-900 dark:bg-violet-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-sm font-bold text-violet-800 dark:text-violet-300">
              <Sparkles size={15} className="shrink-0" />
              {t("إنشاء الأسئلة تلقائيًا بالذكاء الاصطناعي 🪄", "Auto-generate questions with AI 🪄")}
            </p>
            {!isSyncedWithPath && (
              <button
                type="button"
                disabled={isPending}
                onClick={syncWithPathSettings}
                className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2.5 py-1 text-xs font-bold text-violet-700 transition-colors hover:bg-violet-50 disabled:opacity-50 dark:border-violet-700 dark:bg-gray-900 dark:text-violet-300"
              >
                <RefreshCw size={12} />
                {t("مطابقة إعدادات المسار", "Match path settings")}
              </button>
            )}
          </div>

          {/* Live Path Compatibility Summary */}
          <div className="mt-3 rounded-lg border border-emerald-200/80 bg-white/90 p-3 text-xs dark:border-emerald-900/60 dark:bg-gray-900/80">
            <div className="flex flex-wrap items-center gap-2 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={14} className="shrink-0" />
              <span className="font-bold">
                {t(
                  "مرتبط بإعدادات المسار الحالية (من تبويب «إعدادات المسار»)",
                  "Synced with current path settings",
                )}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 font-semibold">
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {formatLessonsCountAr(pathSettings.lessonsPerStage)}
              </span>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {formatQuestionsCountAr(pathSettings.questionsPerLesson)} / درس ·{" "}
                {pathSettings.trophyQuestionsCount} للكأس
              </span>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {t(
                  `حد الترتيب: ${pathSettings.reorderMaxWords} كلمة`,
                  `Reorder limit: ${pathSettings.reorderMaxWords} words`,
                )}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 ${
                  deficit > 0
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                }`}
              >
                {deficit > 0
                  ? t(
                      `الحالي: ${existingQuizCount} / ${stageTargets.minRequired} (ينقصك ${deficit} لتغطية المرحلة)`,
                      `Current: ${existingQuizCount} / ${stageTargets.minRequired} (${deficit} missing)`,
                    )
                  : t(
                      `الحالي: ${existingQuizCount} سؤالًا (يغطّي الحد الأدنى للمرحلة)`,
                      `Current: ${existingQuizCount} questions (meets minimum)`,
                    )}
              </span>
            </div>
          </div>

          <label htmlFor={`ai-fulltext-${matnId}`} className="mb-1 mt-3 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("نص المتن كاملًا", "Full matn text")}
          </label>
          <textarea
            id={`ai-fulltext-${matnId}`}
            rows={6}
            maxLength={20000}
            value={fullText}
            disabled={isPending}
            onChange={(event) => setFullText(event.target.value)}
            placeholder={t(
              "الصق نص المتن أو الفصل كاملًا هنا، وسيقوم الذكاء الاصطناعي بتحليله واستخراج أسئلة متوافقة مع إعدادات المسار الحالية...",
              "Paste the full matn or chapter text here and the AI will extract questions compatible with your current path settings...",
            )}
            className="admin-input"
          />

          <fieldset disabled={isPending} className="mt-3">
            <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
              {t("أنواع الأسئلة المطلوبة", "Question types to include")}
            </legend>

            <div className="mb-2 grid gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-gray-900 dark:text-emerald-300">
                <input
                  type="checkbox"
                  checked={matchesPathTypes}
                  onChange={(event) =>
                    setSelectedTypes(event.target.checked ? [...activePathTypes] : [])
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
                {t(
                  `الأنواع المفعّلة في المسار فقط (${activePathTypes.length})`,
                  `Path active types only (${activePathTypes.length})`,
                )}
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-semibold text-violet-800 dark:border-violet-900 dark:bg-gray-900 dark:text-violet-300">
                <input
                  type="checkbox"
                  checked={selectedTypes.length === MATN_QUIZ_TYPES.length}
                  onChange={(event) =>
                    setSelectedTypes(event.target.checked ? [...MATN_QUIZ_TYPES] : [])
                  }
                  className="h-4 w-4 accent-violet-600"
                />
                {t("تحديد جميع الأنواع الخمسة", "Select all five types")}
              </label>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {TYPE_OPTIONS.map((option) => {
                const badge = getTypeUsageBadge(option.value);
                return (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedTypes.includes(option.value)}
                        onChange={(event) =>
                          setSelectedTypes((current) =>
                            event.target.checked
                              ? [...current, option.value]
                              : current.filter((type) => type !== option.value),
                          )
                        }
                        className="h-4 w-4 shrink-0 accent-violet-600"
                      />
                      <span className="truncate">{t(option.ar, option.en)}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </label>
                );
              })}
            </div>
            {selectedTypes.length === 0 && (
              <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
                {t("اختر نوعًا واحدًا على الأقل.", "Select at least one question type.")}
              </p>
            )}
          </fieldset>

          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
            <label htmlFor={`ai-count-${matnId}`} className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t("عدد الأسئلة", "Question count")}
            </label>
            <select
              id={`ai-count-${matnId}`}
              value={count}
              disabled={isPending}
              onChange={(event) => setCount(Number(event.target.value))}
              className="admin-input w-auto py-1.5"
            >
              {countOptions.map((option) => (
                <option key={option} value={option}>
                  {formatCountOptionLabel(option)}
                </option>
              ))}
            </select>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {t(
                `لتنويع الدروس دون تكرار: ${stageTargets.recommendedPool} أسئلة فأكثر`,
                `For varied slices: ${stageTargets.recommendedPool}+ questions`,
              )}
            </span>
          </div>

          {count > 12 && (
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {t(
                "ملاحظة: توليد أكثر من 12 سؤالًا دفعةً واحدة قد يستغرق وقتًا أطول قليلًا.",
                "Note: generating more than 12 questions at once may take slightly longer.",
              )}
            </p>
          )}

          {selectedTypes.length > 0 && count < selectedTypes.length && (
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
              {t(
                `عدد الأسئلة (${count}) أقل من عدد الأنواع المحددة (${selectedTypes.length}). ارفع العدد أو قلّل الأنواع.`,
                `Question count (${count}) is less than selected types (${selectedTypes.length}). Increase the count or reduce types.`,
              )}
            </p>
          )}

          {mode === "generate" && isPending && (
            <div
              role="status"
              className="mt-3 flex min-w-0 items-center gap-2 rounded-xl border border-violet-200 bg-white p-3 dark:border-violet-800 dark:bg-gray-900"
            >
              <Loader2 size={16} className="shrink-0 animate-spin text-violet-600 dark:text-violet-400" />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t(
                  "جارٍ تحليل المتن وإنشاء أسئلة متوافقة مع المسار...",
                  "Analyzing the matn and creating path-aligned questions...",
                )}
              </span>
            </div>
          )}

          {mode === "save" && isPending && (
            <div
              role="status"
              className="mt-3 flex min-w-0 items-center gap-2 rounded-xl border border-violet-200 bg-white p-3 dark:border-violet-800 dark:bg-gray-900"
            >
              <Loader2 size={16} className="shrink-0 animate-spin text-violet-600 dark:text-violet-400" />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("جارٍ حفظ الأسئلة...", "Saving questions...")}
              </span>
            </div>
          )}

          {drafts.length > 0 && !isPending && (
            <div className="mt-3">
              <p className="text-sm font-bold text-gray-700 dark:text-gray-300">
                {t(
                  `معاينة الأسئلة (${drafts.length}) — عدّل أو احذف قبل الحفظ:`,
                  `Question preview (${drafts.length}) — edit or delete before saving:`,
                )}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {t(
                  "يُعيد محرّك المسار تدوير الأسئلة تلقائيًا عبر أنماط دروس المرحلة المحدّدة في «إعدادات المسار».",
                  "The stage engine automatically adapts questions across the lesson modes configured in Path Settings.",
                )}
              </p>
              <ol className="mt-2 space-y-3">
                {drafts.map((draft, index) => {
                  const wc = countAnswerWords(draft.answer);
                  const warnings = getDraftWarnings(draft);
                  return (
                    <li
                      key={draft.uid}
                      className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-sm font-medium text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                          {index + 1}
                        </span>
                        <select
                          aria-label={t("نوع السؤال", "Question type")}
                          value={draft.type}
                          onChange={(event) => changeType(draft, event.target.value as MatnQuizType)}
                          className="admin-input w-auto py-1 text-sm"
                        >
                          <option value="write">{t("كتابة حرة", "Free writing")}</option>
                          <option value="reorder">{t("ترتيب الكلمات", "Word reorder")}</option>
                          <option value="fill_blank">{t("إكمال الفراغات", "Fill in the blanks")}</option>
                          <option value="mcq">{t("اختيار من متعدد", "Multiple choice")}</option>
                          <option value="voice">{t("جواب صوتي", "Voice answer")}</option>
                        </select>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                          {wc} {wc === 1 ? t("كلمة", "word") : t("كلمات", "words")}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeDraft(draft.uid)}
                          aria-label={t("حذف السؤال", "Delete question")}
                          className="ms-auto rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {warnings.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {warnings.map((warning, wIdx) => (
                            <p
                              key={wIdx}
                              className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
                            >
                              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                              <span>{warning}</span>
                            </p>
                          ))}
                        </div>
                      )}

                      <input
                        type="text"
                        value={draft.question}
                        maxLength={500}
                        onChange={(event) => updateDraft(draft.uid, { question: event.target.value })}
                        placeholder={t("نص السؤال", "Question text")}
                        className="admin-input mt-2"
                      />
                      <textarea
                        rows={2}
                        maxLength={4000}
                        value={draft.answer}
                        onChange={(event) => updateDraft(draft.uid, { answer: event.target.value })}
                        placeholder={t("النص الصحيح", "Correct text")}
                        className="admin-input mt-2"
                      />
                      {draft.type === "mcq" && (
                        <>
                          <textarea
                            rows={4}
                            maxLength={4000}
                            value={draft.optionsText}
                            onChange={(event) => updateDraft(draft.uid, { optionsText: event.target.value })}
                            placeholder={t("الخيارات — خيار واحد في كل سطر", "Options — one per line")}
                            className="admin-input mt-2"
                          />
                          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                            {t(
                              "أضف الإجابة الصحيحة ضمن الخيارات (4 خيارات مفضلة).",
                              "Include the correct answer among the options (4 options preferred).",
                            )}
                          </p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={generate}
              disabled={
                isPending ||
                fullText.trim().length < MIN_TEXT_LENGTH ||
                selectedTypes.length === 0 ||
                count < selectedTypes.length
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mode === "generate" && isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              {t("توليد ومعاينة الأسئلة", "Generate & preview questions")}
            </button>

            {drafts.length > 0 && !isPending && (
              <button
                type="button"
                onClick={saveAll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
              >
                <Save size={14} />
                {t(
                  `حفظ الكل في قاعدة البيانات (${drafts.length})`,
                  `Save all to database (${drafts.length})`,
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setDrafts([]);
              }}
              disabled={isPending}
              className="px-3 py-2 text-sm text-gray-500 disabled:opacity-50 dark:text-gray-400"
            >
              {t("إغلاق", "Close")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}