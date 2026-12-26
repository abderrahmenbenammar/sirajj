"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  HelpCircle,
  Loader2,
  Pencil,
  Sparkles,
  Trash2,
  Trophy,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  TROPHY_CYCLE_KINDS,
  type MatnPathSettingsDTO,
} from "@/lib/matn-settings";
import SirajDialog, { useSirajConfirm, useSirajMessage } from "@/components/ui/SirajDialog";
import SirajTooltip from "@/components/ui/SirajTooltip";
import NewMatnQuizForm from "@/components/admin/NewMatnQuizForm";
import GenerateMatnQuizzes from "@/components/admin/GenerateMatnQuizzes";
import QuizTypeFields, {
  isMatnQuizType,
  optionsToText,
  parseOptionsText,
  pickSurpriseVoiceQuiz,
  type SurpriseVoiceSource,
} from "@/components/admin/QuizTypeFields";
import {
  updateMatn,
  deleteMatn,
  moveMatnStage,
  updateMatnQuiz,
  deleteMatnQuiz,
  saveMatnQuizzes,
} from "@/actions/matn-actions";
import type { MatnQuizType } from "@/actions/matn-actions";
import type { AdminMatn, AdminMatnQuiz } from "@/components/admin/types";

export default function AdminMatnCard({
  matn,
  stageNumber,
  totalStages = 1,
  canMoveUp = true,
  canMoveDown = true,
  pathSettings = DEFAULT_MATN_PATH_SETTINGS,
  previousStageVoiceSource = null,
}: {
  matn: AdminMatn;
  stageNumber?: number;
  totalStages?: number;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  pathSettings?: MatnPathSettingsDTO;
  previousStageVoiceSource?: SurpriseVoiceSource | null;
}) {
  const { t } = useLang();
  const router = useRouter();
  const { dialog, notify } = useSirajMessage();
  const { dialog: confirmDialog, confirm } = useSirajConfirm();

  const resolvedStage = stageNumber ?? (matn.sortOrder > 0 ? matn.sortOrder : 1);
  const maxStage = Math.max(totalStages, resolvedStage);
  const lessonsPerStage = pathSettings.lessonsPerStage;
  const trophyIdx = lessonsPerStage - 1;
  const activeBlueprints = useMemo(
    () => pathSettings.lessonBlueprints.slice(0, lessonsPerStage),
    [pathSettings.lessonBlueprints, lessonsPerStage],
  );

  const [matnEditing, setMatnEditing] = useState(false);
  const [matnTitle, setMatnTitle] = useState(matn.title);
  const [matnDescription, setMatnDescription] = useState(matn.description ?? "");
  const [matnStageOrder, setMatnStageOrder] = useState<number>(resolvedStage);
  const [matnPending, startMatnTransition] = useTransition();

  const [selectedLessonTab, setSelectedLessonTab] = useState<number | "shared" | "all">("all");
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [quizQuestion, setQuizQuestion] = useState("");
  const [quizAnswer, setQuizAnswer] = useState("");
  const [quizType, setQuizType] = useState<MatnQuizType>("write");
  const [quizOptionsText, setQuizOptionsText] = useState("");
  const [quizLessonIndex, setQuizLessonIndex] = useState<number | null>(null);
  const [quizIsSurprise, setQuizIsSurprise] = useState(false);
  const [selectedSurpriseId, setSelectedSurpriseId] = useState<string | null>(null);
  const [quizPending, startQuizTransition] = useTransition();
  const [isDeleting, setIsDeleting] = useState(false);
  const [matnDeleted, setMatnDeleted] = useState(false);
  const [deletingQuizId, setDeletingQuizId] = useState<string | null>(null);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const deleteBusyRef = useRef(false);

  const groupedByLesson = useMemo(() => {
    const groups = new Map<number | "shared", AdminMatnQuiz[]>();
    for (let i = 0; i < lessonsPerStage; i += 1) {
      groups.set(i, []);
    }
    groups.set("shared", []);
    for (const q of matn.quizzes) {
      const idx = q.lessonIndex;
      if (typeof idx === "number" && idx >= 0 && idx < lessonsPerStage) {
        groups.get(idx)?.push(q);
      } else {
        groups.get("shared")?.push(q);
      }
    }
    return groups;
  }, [matn.quizzes, lessonsPerStage]);

  const sharedCount = groupedByLesson.get("shared")?.length ?? 0;

  const generateAllLessons = async () => {
    if (bulkRunning) return;
    const text = (matn.description ?? "").trim();
    if (text.length < 50) {
      notify(
        t(
          "أضف نص المتن أولًا (50 حرفًا على الأقل) من زر تعديل المتن قبل توليد جميع الدروس.",
          "Add the full matn text first (at least 50 characters) via Edit before generating all lessons.",
        ),
        "error",
      );
      return;
    }

    const confirmed = await confirm(
      t(
        `سيتم توليد أسئلة لجميع دروس المرحلة (${lessonsPerStage} دروس) بالتتابع وحفظ كل درس في مكانه المخصّص. قد يستغرق ذلك نحو دقيقة. هل تريد المتابعة؟`,
        `This will generate questions for all ${lessonsPerStage} lessons sequentially and save each into its slot. Continue?`,
      ),
      {
        type: "info",
        title: t("توليد جميع دروس المرحلة", "Generate all stage lessons"),
        confirmLabel: t("ابدأ التوليد", "Start generation"),
      },
    );
    if (!confirmed) return;

    setBulkRunning(true);
    let totalCreated = 0;
    let totalFailed = 0;

    try {
      for (let i = 0; i < lessonsPerStage; i += 1) {
        const bp = activeBlueprints[i];
        const isTrophy = i === trophyIdx || bp?.kind === "trophy";
        const label = bp?.title || t(`الدرس ${i + 1}`, `Lesson ${i + 1}`);
        const desiredCount = isTrophy
          ? pathSettings.trophyQuestionsCount
          : pathSettings.questionsPerLesson;
        const selectedTypes: MatnQuizType[] = isTrophy
          ? [...TROPHY_CYCLE_KINDS].slice(0, Math.max(1, Math.min(TROPHY_CYCLE_KINDS.length, desiredCount)))
          : [bp?.kind === "voice" ? "voice" : (bp?.kind as MatnQuizType) ?? "write"];

        setBulkStatus(
          t(
            `جارٍ توليد الدرس ${i + 1} من ${lessonsPerStage}: ${label}...`,
            `Generating lesson ${i + 1} of ${lessonsPerStage}: ${label}...`,
          ),
        );

        const res = await fetch("/api/admin/generate-matn-quizzes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matnId: matn.id,
            fullText: text,
            questionCount: desiredCount,
            selectedTypes,
          }),
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !Array.isArray(data?.questions) || data.questions.length === 0) {
          totalFailed += 1;
          continue;
        }

        const saveRes = await saveMatnQuizzes({
          matnId: matn.id,
          questions: data.questions.map((q: { question: string; answer: string; type: MatnQuizType; options?: string[] }) => ({
            question: q.question,
            correctAnswer: q.answer,
            type: q.type,
            options: q.type === "mcq" ? q.options : undefined,
            lessonIndex: i,
          })),
        });

        if (saveRes.ok) {
          totalCreated += saveRes.created;
        } else {
          totalFailed += 1;
        }
      }

      if (totalCreated > 0) {
        notify(
          totalFailed > 0
            ? t(
                `تم حفظ ${totalCreated} سؤالًا عبر دروس المرحلة (تعذّر ${totalFailed} درس).`,
                `Saved ${totalCreated} questions (${totalFailed} lesson(s) failed).`,
              )
            : t(
                `تم توليد وحفظ جميع دروس المرحلة (${totalCreated} سؤالًا)!`,
                `Generated and saved all stage lessons (${totalCreated} questions)!`,
              ),
          "success",
        );
        router.refresh();
      } else {
        notify(
          t("تعذر توليد أسئلة للدروس، حاول مجددًا.", "Could not generate lesson questions, try again."),
          "error",
        );
      }
    } catch {
      notify(t("تعذر الاتصال بالخادم أثناء توليد الدروس.", "Network error while generating lessons."), "error");
    } finally {
      setBulkStatus(null);
      setBulkRunning(false);
    }
  };

  const handleMove = (direction: "up" | "down") => {
    startMatnTransition(async () => {
      try {
        const result = await moveMatnStage(matn.id, direction);
        if (result.ok) {
          router.refresh();
        } else {
          notify(result.error, "error");
        }
      } catch (err) {
        console.error("MOVE_MATN_ERROR:", err);
        notify(t("تعذر تغيير ترتيب المرحلة", "Could not reorder stage"), "error");
      }
    });
  };

  const startMatnEdit = () => {
    setMatnTitle(matn.title);
    setMatnDescription(matn.description ?? "");
    setMatnStageOrder(resolvedStage);
    setMatnEditing(true);
  };

  const submitMatnEdit = (event: FormEvent) => {
    event.preventDefault();
    startMatnTransition(async () => {
      try {
        const result = await updateMatn(matn.id, {
          title: matnTitle,
          description: matnDescription,
          sortOrder: matnStageOrder,
        });
        if (result.ok) {
          notify(t("تم تحديث المتن", "Matn updated"), "success");
          setMatnEditing(false);
          router.refresh();
        } else {
          notify(result.error, "error");
        }
      } catch (err) {
        console.error("UPDATE_MATN_ERROR:", err);
        notify(t("حدث خطأ أثناء الاتصال بالسيرفر", "An error occurred while connecting to the server"), "error");
      }
    });
  };

  const handleDelete = async () => {
    if (deleteBusyRef.current) return;
    deleteBusyRef.current = true;
    try {
      const confirmed = await confirm(
        t(
          `هل أنت متأكد من حذف هذا المتن وجميع الأسئلة المرتبطة به؟ سيُحذف المتن «${matn.title}» مع أسئلة التسميع (${matn.quizCount}) نهائيًا ولا يمكن التراجع.`,
          `Are you sure you want to delete this matn and all its related questions? "${matn.title}" and its ${matn.quizCount} recitation questions will be permanently removed and cannot be undone.`,
        ),
        {
          type: "warning",
          title: t("تأكيد حذف المتن", "Confirm matn deletion"),
          confirmLabel: t("حذف نهائي", "Delete forever"),
          confirmVariant: "danger",
        },
      );
      if (!confirmed) return;

      setIsDeleting(true);
      const outcome: boolean | { ok?: boolean; success?: boolean; error?: string } | null | undefined =
        await deleteMatn(matn.id);
      const result: { ok?: boolean; success?: boolean; error?: string } =
        typeof outcome === "object" && outcome !== null ? outcome : { ok: outcome === true };

      if (result?.ok || result?.success) {
        notify(t("تم حذف المتن وأسئلته", "Matn and its questions were deleted"), "success");
        setMatnDeleted(true);
        router.refresh();
      } else {
        notify(result?.error || t("تعذر حذف المتن", "Could not delete the matn"), "error");
        setIsDeleting(false);
      }
    } catch (err) {
      console.error("DELETE_MATN_ERROR:", err);
      notify(t("حدث خطأ أثناء الاتصال بالسيرفر", "An error occurred while connecting to the server"), "error");
      setIsDeleting(false);
    } finally {
      setIsDeleting(false);
      deleteBusyRef.current = false;
    }
  };

  const startQuizEdit = (quiz: AdminMatnQuiz) => {
    setQuizQuestion(quiz.question);
    setQuizAnswer(quiz.correctAnswer);
    setQuizType(isMatnQuizType(quiz.type) ? quiz.type : "write");
    setQuizOptionsText(optionsToText(quiz.options));
    setQuizLessonIndex(typeof quiz.lessonIndex === "number" ? quiz.lessonIndex : null);
    setQuizIsSurprise(false);
    setSelectedSurpriseId(null);
    setEditingQuizId(quiz.id);
  };

  const applyEditSurpriseQuiz = (quizId?: string) => {
    if (!previousStageVoiceSource) {
      notify(
        t("لا توجد مرحلة سابقة لجلب سؤال مباغت منها.", "No previous stage to pull a surprise question from."),
        "error",
      );
      return;
    }
    if (previousStageVoiceSource.quizzes.length === 0) {
      notify(
        t(
          `المرحلة السابقة («${previousStageVoiceSource.stageTitle}») لا تحتوي على أسئلة بجواب صوتي.`,
          `Previous stage ("${previousStageVoiceSource.stageTitle}") has no voice-answer questions.`,
        ),
        "error",
      );
      return;
    }
    const picked = pickSurpriseVoiceQuiz(previousStageVoiceSource.quizzes, matn.quizzes, quizId);
    if (!picked) return;
    setQuizQuestion(picked.question);
    setQuizAnswer(picked.correctAnswer);
    setQuizType("voice");
    setQuizOptionsText("");
    setQuizIsSurprise(true);
    setSelectedSurpriseId(picked.id);
  };

  const submitQuizEdit = (event: FormEvent, quiz: AdminMatnQuiz) => {
    event.preventDefault();
    startQuizTransition(async () => {
      try {
        const result = await updateMatnQuiz(quiz.id, {
          question: quizQuestion,
          correctAnswer: quizAnswer,
          type: quizType,
          options: quizType === "mcq" ? parseOptionsText(quizOptionsText) : undefined,
          lessonIndex: quizLessonIndex,
        });
        if (result.ok) {
          notify(t("تم تحديث السؤال", "Question updated"), "success");
          setEditingQuizId(null);
          setQuizIsSurprise(false);
          setSelectedSurpriseId(null);
          router.refresh();
        } else {
          notify(result.error, "error");
        }
      } catch (err) {
        console.error("UPDATE_QUIZ_ERROR:", err);
        notify(t("حدث خطأ أثناء الاتصال بالسيرفر", "An error occurred while connecting to the server"), "error");
      }
    });
  };

  const removeQuiz = async (quiz: AdminMatnQuiz) => {
    if (deleteBusyRef.current) return;
    deleteBusyRef.current = true;
    try {
      const confirmed = await confirm(
        t(
          `سيتم حذف السؤال: «${quiz.question}» نهائيًا.`,
          `The question "${quiz.question}" will be permanently deleted.`,
        ),
        {
          type: "warning",
          title: t("حذف السؤال", "Delete question"),
          confirmLabel: t("حذف", "Delete"),
          confirmVariant: "danger",
        },
      );
      if (!confirmed) return;

      setDeletingQuizId(quiz.id);
      try {
        const outcome: boolean | { ok?: boolean; success?: boolean; error?: string } | null | undefined =
          await deleteMatnQuiz(quiz.id);
        const result: { ok?: boolean; success?: boolean; error?: string } =
          typeof outcome === "object" && outcome !== null ? outcome : { ok: outcome === true };
        if (result?.ok || result?.success) {
          notify(t("تم حذف السؤال", "Question deleted"), "success");
          router.refresh();
        } else {
          notify(result?.error || t("تعذر حذف السؤال", "Could not delete the question"), "error");
        }
      } catch (err) {
        console.error("DELETE_QUIZ_ERROR:", err);
        notify(t("حدث خطأ أثناء الاتصال بالسيرفر", "An error occurred while connecting to the server"), "error");
      }
    } finally {
      setDeletingQuizId(null);
      deleteBusyRef.current = false;
    }
  };

  const visibleQuizzes = useMemo(() => {
    if (selectedLessonTab === "all") return matn.quizzes;
    return groupedByLesson.get(selectedLessonTab) ?? [];
  }, [selectedLessonTab, matn.quizzes, groupedByLesson]);

  if (matnDeleted) {
    return <SirajDialog {...dialog} />;
  }

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
      <div className="flex flex-wrap min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-extrabold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              {t(`المرحلة ${resolvedStage}`, `Stage ${resolvedStage}`)}
            </span>
          </div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{matn.title}</h2>
          {matn.description && (
            <p className="mt-1 line-clamp-3 break-words text-sm text-gray-500 dark:text-gray-400">
              {matn.description}
            </p>
          )}
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-1">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <HelpCircle size={13} />
            {matn.quizCount} {matn.quizCount === 1 ? "سؤال" : "أسئلة"}
          </span>
          <SirajTooltip label={t("تقديم مرحلة (لأعلى)", "Move stage up")} side="top">
            <button
              type="button"
              onClick={() => handleMove("up")}
              disabled={matnPending || !canMoveUp}
              aria-label={t("تحريك لأعلى", "Move up")}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-emerald-600 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-emerald-400"
            >
              <ArrowUp size={16} />
            </button>
          </SirajTooltip>
          <SirajTooltip label={t("تأخير مرحلة (لأسفل)", "Move stage down")} side="top">
            <button
              type="button"
              onClick={() => handleMove("down")}
              disabled={matnPending || !canMoveDown}
              aria-label={t("تحريك لأسفل", "Move down")}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-emerald-600 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-emerald-400"
            >
              <ArrowDown size={16} />
            </button>
          </SirajTooltip>
          <SirajTooltip label={t("تعديل المتن", "Edit matn")} side="top">
            <button
              type="button"
              onClick={startMatnEdit}
              disabled={matnPending}
              aria-label={`${t("تعديل", "Edit")} ${matn.title}`}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-emerald-600 disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-emerald-400"
            >
              <Pencil size={16} />
            </button>
          </SirajTooltip>
          <SirajTooltip label={t("حذف المتن وأسئلته", "Delete matn and its questions")} side="top">
            <button
              type="button"
              onClick={handleDelete}
              disabled={matnPending || isDeleting}
              aria-label={`${t("حذف", "Delete")} ${matn.title}`}
              aria-busy={isDeleting}
              className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-40 dark:hover:bg-red-950/30"
            >
              {isDeleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
            </button>
          </SirajTooltip>
        </div>
      </div>

      {matnEditing && (
        <form
          onSubmit={submitMatnEdit}
          className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <div>
              <label htmlFor={`matn-edit-title-${matn.id}`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("عنوان المتن", "Matn title")}
              </label>
              <input
                id={`matn-edit-title-${matn.id}`}
                required
                minLength={3}
                maxLength={200}
                value={matnTitle}
                disabled={matnPending}
                onChange={(e) => setMatnTitle(e.target.value)}
                className="admin-input"
              />
            </div>
            <div>
              <label htmlFor={`matn-edit-stage-${matn.id}`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("المرحلة", "Stage")}
              </label>
              <select
                id={`matn-edit-stage-${matn.id}`}
                value={matnStageOrder}
                disabled={matnPending}
                onChange={(e) => setMatnStageOrder(Number(e.target.value))}
                className="admin-input"
              >
                {Array.from({ length: maxStage }, (_, i) => i + 1).map((stage) => (
                  <option key={stage} value={stage}>
                    {t(`المرحلة ${stage}`, `Stage ${stage}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label htmlFor={`matn-edit-description-${matn.id}`} className="mb-1 mt-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("نص المتن", "Matn text")}
          </label>
          <textarea
            id={`matn-edit-description-${matn.id}`}
            rows={3}
            maxLength={20000}
            value={matnDescription}
            disabled={matnPending}
            onChange={(e) => setMatnDescription(e.target.value)}
            className="admin-input"
          />
          <div className="mt-2 flex min-w-0 gap-2">
            <button type="submit" disabled={matnPending} className="admin-button w-auto px-5 disabled:opacity-50">
              {matnPending ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save changes")}
            </button>
            <button
              type="button"
              disabled={matnPending}
              onClick={() => setMatnEditing(false)}
              className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400"
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      )}

      {/* Bulk Generate All Lessons Action */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200/70 bg-violet-50/40 p-3 dark:border-violet-900/60 dark:bg-violet-950/20">
        <div className="min-w-0 text-xs text-violet-900 dark:text-violet-200">
          <p className="font-bold">
            {t(
              `توليد جميع دروس المرحلة (${lessonsPerStage} دروس)`,
              `Generate all ${lessonsPerStage} stage lessons`,
            )}
          </p>
          <p className="mt-0.5 text-violet-700/80 dark:text-violet-300/80">
            {t(
              "يوزّع الذكاء الاصطناعي الأسئلة تلقائيًا على كل درس حسب نوعه وعدده في «إعدادات المسار».",
              "AI generates questions sequentially for each lesson slot based on your Path Settings.",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={generateAllLessons}
          disabled={bulkRunning}
          className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
        >
          {bulkRunning ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {bulkRunning ? t("جارٍ التوليد...", "Generating...") : t(`توليد جميع الدروس (${lessonsPerStage})`, `Generate all ${lessonsPerStage} lessons`)}
        </button>
      </div>

      {bulkStatus && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs font-semibold text-violet-800 dark:border-violet-800 dark:bg-gray-900 dark:text-violet-300"
        >
          <Loader2 size={14} className="animate-spin shrink-0" />
          <span>{bulkStatus}</span>
        </div>
      )}

      {/* Lesson Filter Tabs */}
      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-gray-200 pb-3 dark:border-gray-800">
        <button
          type="button"
          onClick={() => setSelectedLessonTab("all")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
            selectedLessonTab === "all"
              ? "bg-emerald-600 text-white"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
          }`}
        >
          {t(`الكل (${matn.quizzes.length})`, `All (${matn.quizzes.length})`)}
        </button>
        {activeBlueprints.map((bp, i) => {
          const isTrophy = i === trophyIdx || bp.kind === "trophy";
          const count = groupedByLesson.get(i)?.length ?? 0;
          const active = selectedLessonTab === i;
          return (
            <button
              key={i}
              type="button"
              onClick={() => setSelectedLessonTab(i)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? isTrophy
                    ? "bg-amber-500 text-white"
                    : "bg-emerald-600 text-white"
                  : isTrophy
                    ? "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
              }`}
            >
              {isTrophy && <Trophy size={12} />}
              <span>{bp.shortLabel || t(`الدرس ${i + 1}`, `Lesson ${i + 1}`)}</span>
              <span className="opacity-80">({count})</span>
            </button>
          );
        })}
        {sharedCount > 0 && (
          <button
            type="button"
            onClick={() => setSelectedLessonTab("shared")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              selectedLessonTab === "shared"
                ? "bg-slate-700 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {t(`عام (${sharedCount})`, `Shared (${sharedCount})`)}
          </button>
        )}
      </div>

      {/* Visible Quizzes List */}
      {visibleQuizzes.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {visibleQuizzes.map((quiz, index) => {
            const lessonIdx = typeof quiz.lessonIndex === "number" ? quiz.lessonIndex : null;
            const lessonLabel =
              lessonIdx !== null && activeBlueprints[lessonIdx]
                ? activeBlueprints[lessonIdx].shortLabel || t(`الدرس ${lessonIdx + 1}`, `Lesson ${lessonIdx + 1}`)
                : t("عام", "Shared");
            return (
              <li key={quiz.id} className="rounded-xl bg-gray-50 p-3 text-sm dark:bg-gray-800">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                        {lessonLabel}
                      </span>
                      <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                        {quiz.type}
                      </span>
                    </div>
                    <p className="min-w-0 font-bold text-gray-900 dark:text-white">
                      <span className="ms-1 text-gray-400">{index + 1}.</span> {quiz.question}
                    </p>
                  </div>
                  <div className="flex min-w-0 shrink-0 items-center gap-0.5">
                    <SirajTooltip label={t("تعديل السؤال", "Edit question")} side="top">
                      <button
                        type="button"
                        onClick={() => startQuizEdit(quiz)}
                        disabled={quizPending}
                        aria-label={`${t("تعديل السؤال", "Edit question")} ${index + 1}`}
                        className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-emerald-600 disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-emerald-400"
                      >
                        <Pencil size={15} />
                      </button>
                    </SirajTooltip>
                    <SirajTooltip label={t("حذف السؤال", "Delete question")} side="top">
                      <button
                        type="button"
                        onClick={() => removeQuiz(quiz)}
                        disabled={quizPending || deletingQuizId === quiz.id}
                        aria-label={`${t("حذف السؤال", "Delete question")} ${index + 1}`}
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40 dark:hover:bg-red-950/30"
                      >
                        {deletingQuizId === quiz.id ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Trash2 size={15} />
                        )}
                      </button>
                    </SirajTooltip>
                  </div>
                </div>
                <p className="mt-1 line-clamp-2 text-sm leading-6 text-gray-600 dark:text-gray-300">
                  {quiz.correctAnswer}
                </p>

                {editingQuizId === quiz.id && (
                  <form
                    onSubmit={(event) => submitQuizEdit(event, quiz)}
                    className="mt-2 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900"
                  >
                    <div className="mb-2">
                      <label htmlFor={`quiz-edit-lesson-${quiz.id}`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        {t("الدرس داخل المرحلة", "Lesson in stage")}
                      </label>
                      <select
                        id={`quiz-edit-lesson-${quiz.id}`}
                        value={quizLessonIndex === null ? "" : String(quizLessonIndex)}
                        disabled={quizPending}
                        onChange={(e) => setQuizLessonIndex(e.target.value === "" ? null : Number(e.target.value))}
                        className="admin-input w-auto"
                      >
                        <option value="">{t("عام (تدوير تلقائي)", "Shared (auto-rotate)")}</option>
                        {activeBlueprints.map((bp, i) => (
                          <option key={i} value={String(i)}>
                            {t(`الدرس ${i + 1}: ${bp.title}`, `Lesson ${i + 1}: ${bp.title}`)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label htmlFor={`quiz-edit-question-${quiz.id}`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      {t("السؤال/المقطع", "Question / passage")}
                    </label>
                    <input
                      id={`quiz-edit-question-${quiz.id}`}
                      required
                      minLength={3}
                      maxLength={500}
                      value={quizQuestion}
                      disabled={quizPending}
                      onChange={(e) => setQuizQuestion(e.target.value)}
                      className="admin-input"
                    />
                    <label htmlFor={`quiz-edit-answer-${quiz.id}`} className="mb-1 mt-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      {t("النص الصحيح", "Correct text")}
                    </label>
                    <textarea
                      id={`quiz-edit-answer-${quiz.id}`}
                      required
                      rows={3}
                      maxLength={4000}
                      value={quizAnswer}
                      disabled={quizPending}
                      onChange={(e) => setQuizAnswer(e.target.value)}
                      className="admin-input"
                    />
                    <QuizTypeFields
                      idPrefix={`quiz-edit-${quiz.id}`}
                      type={quizType}
                      onTypeChange={(nextType) => {
                        setQuizIsSurprise(false);
                        setSelectedSurpriseId(null);
                        setQuizType(nextType);
                      }}
                      optionsText={quizOptionsText}
                      onOptionsTextChange={setQuizOptionsText}
                      disabled={quizPending}
                      surpriseSource={previousStageVoiceSource}
                      isSurpriseSelected={quizIsSurprise}
                      selectedSurpriseId={selectedSurpriseId}
                      onSurpriseSelect={() => applyEditSurpriseQuiz()}
                      onSurprisePick={(quizId) => applyEditSurpriseQuiz(quizId)}
                    />
                    <div className="mt-2 flex min-w-0 gap-2">
                      <button type="submit" disabled={quizPending} className="admin-button w-auto px-5 disabled:opacity-50">
                        {quizPending ? t("جارٍ الحفظ...", "Saving...") : t("حفظ السؤال", "Save question")}
                      </button>
                      <button
                        type="button"
                        disabled={quizPending}
                        onClick={() => {
                          setEditingQuizId(null);
                          setQuizIsSurprise(false);
                          setSelectedSurpriseId(null);
                        }}
                        className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400"
                      >
                        {t("إلغاء", "Cancel")}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed border-gray-200 p-4 text-center text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
          {t("لا توجد أسئلة مخصّصة في هذا الدرس بعد.", "No questions assigned to this lesson yet.")}
        </p>
      )}

      <GenerateMatnQuizzes
        matnId={matn.id}
        initialText={matn.description ?? ""}
        existingQuizCount={matn.quizCount}
        pathSettings={pathSettings}
      />

      <NewMatnQuizForm
        matnId={matn.id}
        surpriseSource={previousStageVoiceSource}
        existingQuizzes={matn.quizzes}
      />

      <SirajDialog {...dialog} />
      <SirajDialog {...confirmDialog} />
    </section>
  );
}