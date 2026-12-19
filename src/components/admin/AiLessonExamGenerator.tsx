"use client";

import { useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import type { SirajDialogType } from "@/components/ui/SirajDialog";
import {
  MAX_EXAM_SOURCE_CHARS,
  isTrueFalsePair,
  shuffleQuestionOptions,
  stripSubtitleFormatting,
  type DraftAiQuestion,
  type ExamDiacritics,
  type ExamDifficulty,
  type ExamFormat,
  type ExamPointsMode,
  type ExamSourceMode,
  type ExamStyle,
  type GenerateExamResponse,
} from "@/lib/ai-exam-generator";

export type AiLessonOption = {
  id: string;
  titleAr: string;
  titleEn?: string;
  orderIndex?: number;
  subtitleUrl?: string | null;
};

export type AiCourseOption = {
  id: string;
  titleAr: string;
  lessons: AiLessonOption[];
};

export type AiExamOption = {
  id: string;
  courseId: string;
  lessonId: string | null;
  titleAr: string;
};

type Notify = (message: string, type?: SirajDialogType, title?: string) => void;

function localId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const STYLE_OPTIONS: Array<{ value: ExamStyle; ar: string; en: string }> = [
  { value: "recall", ar: "تذكّر واستحضار", en: "Recall" },
  { value: "comprehension", ar: "فهم وتفسير", en: "Comprehension" },
  { value: "application", ar: "تطبيق وأمثلة", en: "Application" },
  { value: "analysis", ar: "تحليل وتمييز", en: "Analysis" },
];

const DIFF_META: Record<"easy" | "medium" | "hard", { ar: string; en: string; cls: string }> = {
  easy: {
    ar: "سهل",
    en: "Easy",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60",
  },
  medium: {
    ar: "متوسط",
    en: "Medium",
    cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60",
  },
  hard: {
    ar: "صعب",
    en: "Hard",
    cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60",
  },
};

export default function AiLessonExamGenerator({
  courses,
  exams,
  lockedCourse,
  defaultOpen = false,
  onSaved,
  notify,
}: {
  courses?: AiCourseOption[];
  exams: AiExamOption[];
  lockedCourse?: AiCourseOption;
  defaultOpen?: boolean;
  onSaved: (examId?: string) => Promise<void>;
  notify: Notify;
}) {
  const { t } = useLang();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const courseList = useMemo(
    () => (lockedCourse ? [lockedCourse] : (courses ?? [])),
    [lockedCourse, courses]
  );

  const [open, setOpen] = useState(defaultOpen);
  const [selectedCourseId, setSelectedCourseId] = useState(lockedCourse?.id ?? "");
  const [selectedLessonId, setSelectedLessonId] = useState("");
  const [saveMode, setSaveMode] = useState<"new" | "append">("new");
  const [targetExamId, setTargetExamId] = useState("");

  // Source settings
  const [sourceMode, setSourceMode] = useState<ExamSourceMode>("topic");
  const [sourceText, setSourceText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [focusInstructions, setFocusInstructions] = useState("");

  // Generation settings
  const [questionCount, setQuestionCount] = useState(5);
  const [optionsCount, setOptionsCount] = useState(4);
  const [difficulty, setDifficulty] = useState<ExamDifficulty>("medium");
  const [questionFormat, setQuestionFormat] = useState<ExamFormat>("mcq");
  const [questionStyles, setQuestionStyles] = useState<ExamStyle[]>(["recall", "comprehension"]);
  const [pointsMode, setPointsMode] = useState<ExamPointsMode>("uniform");
  const [defaultPoints, setDefaultPoints] = useState(1);
  const [diacriticsMode, setDiacriticsMode] = useState<ExamDiacritics>("light");
  const [strictSourceOnly, setStrictSourceOnly] = useState(true);
  const [qualityReview, setQualityReview] = useState(true);
  const [includeExplanation, setIncludeExplanation] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [generateEnglish, setGenerateEnglish] = useState(false);
  const [suggestTitle, setSuggestTitle] = useState(true);
  const [avoidExisting, setAvoidExisting] = useState(true);

  // Exam creation settings
  const [titleAr, setTitleAr] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [passingScore, setPassingScore] = useState(60);
  const [maxAttempts, setMaxAttempts] = useState(3);

  // Preview state
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [questions, setQuestions] = useState<DraftAiQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showExplanations, setShowExplanations] = useState(true);
  const [lastMeta, setLastMeta] = useState<{ model: string; reviewed: number; chars: number } | null>(null);

  const effectiveCourseId = lockedCourse?.id ?? selectedCourseId;
  const currentCourse = useMemo(
    () => courseList.find((c) => c.id === effectiveCourseId) ?? null,
    [courseList, effectiveCourseId]
  );

  const courseExams = useMemo(
    () => exams.filter((e) => e.courseId === effectiveCourseId),
    [exams, effectiveCourseId]
  );

  const examByLessonId = useMemo(() => {
    const map = new Map<string, AiExamOption>();
    for (const exam of courseExams) {
      if (exam.lessonId) map.set(exam.lessonId, exam);
    }
    return map;
  }, [courseExams]);

  const currentLesson = useMemo(
    () => currentCourse?.lessons.find((l) => l.id === selectedLessonId) ?? null,
    [currentCourse, selectedLessonId]
  );

  const linkedExam = selectedLessonId ? (examByLessonId.get(selectedLessonId) ?? null) : null;
  const effectiveSaveMode: "new" | "append" = linkedExam ? "append" : saveMode;
  const effectiveTargetExamId = linkedExam ? linkedExam.id : targetExamId;
  const subtitleKnownMissing =
    currentLesson !== null &&
    currentLesson.subtitleUrl !== undefined &&
    !currentLesson.subtitleUrl;

  const selectedQuestions = useMemo(() => {
    const idSet = new Set(selectedIds);
    return questions.filter((q) => idSet.has(q.id));
  }, [questions, selectedIds]);

  const totalSelectedPoints = useMemo(
    () => selectedQuestions.reduce((sum, q) => sum + (Number.isInteger(q.points) && q.points >= 1 ? q.points : 0), 0),
    [selectedQuestions]
  );

  const difficultyBreakdown = useMemo(() => {
    const counts = { easy: 0, medium: 0, hard: 0 };
    for (const q of selectedQuestions) counts[q.difficulty] += 1;
    return counts;
  }, [selectedQuestions]);

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    setSelectedLessonId("");
    setTargetExamId("");
    setSaveMode("new");
    setError("");
  };

  const handleLessonChange = (nextLessonId: string) => {
    setSelectedLessonId(nextLessonId);
    setError("");
    const existing = nextLessonId ? examByLessonId.get(nextLessonId) : undefined;
    if (existing) {
      setSaveMode("append");
      setTargetExamId(existing.id);
    } else if (saveMode === "append" && !courseExams.some((e) => e.id === targetExamId)) {
      setSaveMode("new");
      setTargetExamId("");
    }
    const lessonObj = currentCourse?.lessons.find((l) => l.id === nextLessonId);
    if (lessonObj && !titleAr.trim()) {
      setTitleAr(`اختبار ${lessonObj.titleAr}`);
    }
  };

  const toggleStyle = (style: ExamStyle) => {
    setQuestionStyles((prev) => {
      if (prev.includes(style)) {
        return prev.length > 1 ? prev.filter((s) => s !== style) : prev;
      }
      return [...prev, style];
    });
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const raw = await file.text();
      const cleaned = stripSubtitleFormatting(raw);
      if (cleaned.length < 30) {
        setError(t("الملف قصير جدًا أو لا يحتوي على نص قابل للاستخدام.", "File is too short or has no usable text."));
        return;
      }
      const truncated = cleaned.length > MAX_EXAM_SOURCE_CHARS;
      setSourceText(cleaned.slice(0, MAX_EXAM_SOURCE_CHARS));
      setUploadedFileName(file.name);
      setSourceMode("text");
      setError("");
      if (truncated) {
        notify(
          t(
            `تم اقتطاع النص عند أول ${MAX_EXAM_SOURCE_CHARS.toLocaleString("en-US")} حرف.`,
            `Text was truncated to the first ${MAX_EXAM_SOURCE_CHARS.toLocaleString("en-US")} characters.`
          ),
          "warning"
        );
      }
    } catch {
      setError(t("تعذر قراءة الملف المختار.", "Could not read the selected file."));
    }
  };

  const runGenerate = async (appendToPreview: boolean) => {
    if (!effectiveCourseId) {
      setError(t("اختر الدورة أولًا.", "Select a course first."));
      return;
    }
    if (sourceMode === "text" && stripSubtitleFormatting(sourceText).length < 30) {
      setError(
        t(
          "أدخل نص الدرس أو تفريغه (30 حرفًا على الأقل)، أو بدّل إلى «من عنوان الدرس».",
          "Enter at least 30 characters of lesson text, or switch to topic mode."
        )
      );
      return;
    }
    if (sourceMode === "subtitle" && !selectedLessonId) {
      setError(t("اختر درسًا محددًا لاستخدام ملف الترجمة المرفق به.", "Select a specific lesson to use its subtitle file."));
      return;
    }

    setGenerating(true);
    setError("");

    try {
      const response = await fetch("/api/admin/exams/generate-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: effectiveCourseId,
          lessonId: selectedLessonId || null,
          avoidExamId: avoidExisting && effectiveSaveMode === "append" && effectiveTargetExamId ? effectiveTargetExamId : null,
          sourceMode,
          sourceText: sourceMode === "text" ? sourceText : "",
          questionCount,
          optionsCount,
          difficulty,
          questionFormat,
          questionStyles,
          pointsMode,
          defaultPoints,
          diacriticsMode,
          strictSourceOnly,
          qualityReview,
          includeExplanation,
          shuffleOptions,
          generateEnglish,
          suggestTitle,
          focusInstructions,
          existingQuestions: appendToPreview ? questions.map((q) => q.questionTextAr).slice(0, 60) : [],
        }),
      });

      const data = (await response.json().catch(() => null)) as (GenerateExamResponse & { error?: string; details?: string }) | null;
      if (!response.ok || !data || !Array.isArray(data.questions)) {
        const details = data?.details ? `\n${data.details}` : "";
        throw new Error(`${data?.error ?? t("تعذر توليد الأسئلة.", "Could not generate questions.")}${details}`);
      }

      if (appendToPreview) {
        setQuestions((prev) => [...prev, ...data.questions]);
        setSelectedIds((prev) => [...prev, ...data.questions.map((q) => q.id)]);
      } else {
        setQuestions(data.questions);
        setSelectedIds(data.questions.map((q) => q.id));
        if (suggestTitle && data.suggestedTitleAr && (!titleAr.trim() || titleAr.startsWith("اختبار "))) {
          setTitleAr(data.suggestedTitleAr);
        }
        if (suggestTitle && data.suggestedTitleEn) {
          setTitleEn(data.suggestedTitleEn);
        }
      }

      setLastMeta({
        model: data.modelUsed,
        reviewed: data.reviewedCount,
        chars: data.sourceCharsUsed,
      });

      notify(
        t(
          `تم توليد ${data.questions.length} سؤالًا بنجاح.`,
          `Generated ${data.questions.length} question(s) successfully.`
        ),
        "success"
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : t("تعذر توليد الأسئلة.", "Could not generate questions.");
      setError(message);
      notify(message, "error");
    } finally {
      setGenerating(false);
    }
  };

  const toggleSelectQuestion = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const updateQuestion = (id: string, patch: Partial<DraftAiQuestion>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const updateOption = (questionId: string, optionId: string, patch: { optionTextAr?: string; optionTextEn?: string }) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? { ...q, options: q.options.map((o) => (o.id === optionId ? { ...o, ...patch } : o)) }
          : q
      )
    );
  };

  const setCorrectOption = (questionId: string, optionId: string) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? { ...q, options: q.options.map((o) => ({ ...o, isCorrect: o.id === optionId })) }
          : q
      )
    );
  };

  const addOption = (questionId: string) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId && q.options.length < 6
          ? {
              ...q,
              options: [
                ...q.options,
                { id: localId("opt"), optionTextAr: "", optionTextEn: "", isCorrect: false },
              ],
            }
          : q
      )
    );
  };

  const removeOption = (questionId: string, optionId: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId || q.options.length <= 2) return q;
        const nextOpts = q.options.filter((o) => o.id !== optionId);
        if (!nextOpts.some((o) => o.isCorrect)) nextOpts[0] = { ...nextOpts[0], isCorrect: true };
        return { ...q, options: nextOpts };
      })
    );
  };

  const shuffleOneQuestion = (questionId: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, options: shuffleQuestionOptions(q.options, true) } : q))
    );
  };

  const shuffleAllOptions = () => {
    setQuestions((prev) =>
      prev.map((q) => (isTrueFalsePair(q.options) ? q : { ...q, options: shuffleQuestionOptions(q.options, true) }))
    );
  };

  const deleteQuestion = (questionId: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== questionId));
    setSelectedIds((prev) => prev.filter((id) => id !== questionId));
  };

  const addManualQuestion = () => {
    const qId = localId("mq");
    const newQ: DraftAiQuestion = {
      id: qId,
      questionTextAr: "",
      questionTextEn: "",
      kind: "mcq",
      difficulty: "medium",
      points: defaultPoints,
      explanation: "",
      qualityWarning: false,
      options: Array.from({ length: Math.max(2, Math.min(optionsCount, 5)) }, (_, idx) => ({
        id: localId("mo"),
        optionTextAr: "",
        optionTextEn: "",
        isCorrect: idx === 0,
      })),
    };
    setQuestions((prev) => [...prev, newQ]);
    setSelectedIds((prev) => [...prev, qId]);
  };

  const handleSave = async () => {
    if (!effectiveCourseId) {
      setError(t("اختر الدورة أولًا.", "Select a course first."));
      return;
    }
    if (selectedQuestions.length === 0) {
      setError(t("حدّد سؤالًا واحدًا على الأقل للحفظ.", "Select at least one question to save."));
      return;
    }
    if (effectiveSaveMode === "append" && !effectiveTargetExamId) {
      setError(t("اختر الاختبار المستهدف لإضافة الأسئلة إليه.", "Select a target exam."));
      return;
    }
    if (effectiveSaveMode === "new") {
      if (!Number.isInteger(passingScore) || passingScore < 0 || passingScore > 100) {
        setError(t("درجة النجاح يجب أن تكون بين 0 و 100.", "Passing score must be between 0 and 100."));
        return;
      }
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        setError(t("عدد المحاولات يجب أن يكون 1 على الأقل.", "Max attempts must be at least 1."));
        return;
      }
    }

    for (const [idx, q] of selectedQuestions.entries()) {
      const label = `${t("السؤال", "Question")} ${idx + 1}`;
      if (!q.questionTextAr.trim()) {
        setError(`${label}: ${t("نص السؤال مطلوب.", "Question text is required.")}`);
        return;
      }
      if (!Number.isInteger(q.points) || q.points < 1) {
        setError(`${label}: ${t("الدرجة يجب أن تكون رقمًا صحيحًا أكبر من صفر.", "Points must be a positive integer.")}`);
        return;
      }
      if (q.options.length < 2 || q.options.some((o) => !o.optionTextAr.trim())) {
        setError(`${label}: ${t("أكمل نص جميع الخيارات (خياران على الأقل).", "Fill in all options (minimum 2).")}`);
        return;
      }
      if (q.options.filter((o) => o.isCorrect).length !== 1) {
        setError(`${label}: ${t("حدّد إجابة صحيحة واحدة فقط.", "Select exactly one correct option.")}`);
        return;
      }
    }

    setSaving(true);
    setError("");

    const payloadQuestions = selectedQuestions.map((q) => ({
      questionTextAr: q.questionTextAr.trim(),
      questionTextEn: q.questionTextEn.trim() || undefined,
      points: q.points,
      options: q.options.map((o) => ({
        optionTextAr: o.optionTextAr.trim(),
        optionTextEn: o.optionTextEn.trim() || undefined,
        isCorrect: o.isCorrect,
      })),
    }));

    try {
      let savedExamId: string | undefined;
      let trFallback = false;

      if (effectiveSaveMode === "append") {
        const response = await fetch(`/api/admin/exams/${effectiveTargetExamId}/questions/bulk`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questions: payloadQuestions }),
        });
        const data = (await response.json().catch(() => null)) as
          | { createdCount?: number; examId?: string; translationFallbackCount?: number; error?: string }
          | null;
        if (!response.ok) {
          throw new Error(data?.error ?? t("تعذر إضافة الأسئلة إلى الاختبار.", "Could not append questions."));
        }
        savedExamId = data?.examId ?? effectiveTargetExamId;
        trFallback = (data?.translationFallbackCount ?? 0) > 0;
        notify(
          t(
            `تمت إضافة ${data?.createdCount ?? payloadQuestions.length} سؤالًا إلى الاختبار${trFallback ? " (تُؤجّلت ترجمة بعض النصوص — أكملها من لوحة التحكم)." : "."}`,
            `Added ${data?.createdCount ?? payloadQuestions.length} question(s) to the exam${trFallback ? " (some translations fell back)." : "."}`
          ),
          trFallback ? "warning" : "success"
        );
      } else {
        const response = await fetch("/api/admin/exams", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            courseId: effectiveCourseId,
            lessonId: selectedLessonId || undefined,
            titleAr: titleAr.trim() || undefined,
            titleEn: titleEn.trim() || undefined,
            passingScorePercentage: passingScore,
            maxAttempts,
            questions: payloadQuestions,
          }),
        });
        const data = (await response.json().catch(() => null)) as { id?: string; error?: string } | null;
        if (!response.ok) {
          throw new Error(data?.error ?? t("تعذر إنشاء الاختبار.", "Could not create exam."));
        }
        savedExamId = data?.id;
        trFallback = response.headers.get("X-Siraj-Translation-Fallback") === "true";
        notify(
          t(
            `تم إنشاء الاختبار وحفظ ${payloadQuestions.length} سؤالًا${trFallback ? " (بعض الترجمات تحتاج إكمالًا من لوحة التحكم)." : "."}`,
            `Exam created with ${payloadQuestions.length} question(s)${trFallback ? " (some translations need backfill)." : "."}`
          ),
          trFallback ? "warning" : "success"
        );
      }

      setQuestions([]);
      setSelectedIds([]);
      setTitleAr("");
      setTitleEn("");
      setLastMeta(null);
      await onSaved(savedExamId);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("تعذر حفظ الاختبار.", "Could not save exam.");
      setError(message);
      notify(message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-start hover:bg-emerald-50/80 dark:hover:bg-emerald-950/30 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0 w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Sparkles size={18} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              {t("إنشاء اختبار درس بالذكاء الاصطناعي", "AI Lesson Exam Generator")}
              {selectedIds.length > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                  {t(`${selectedIds.length} سؤال للمراجعة`, `${selectedIds.length} ready`)}
                </span>
              )}
            </p>
            <p className="text-xs text-gray-600 dark:text-gray-400 truncate">
              {t(
                "توليد أسئلة اختيار من متعدد وصواب/خطأ من تفريغ الدرس أو ملف الترجمة أو العنوان مع كامل الإعدادات.",
                "Generate MCQ and true/false questions from transcript, subtitles, or title with full controls."
              )}
            </p>
          </div>
        </div>
        {open ? <ChevronUp size={18} className="shrink-0 text-gray-500" /> : <ChevronDown size={18} className="shrink-0 text-gray-500" />}
      </button>

      {open && (
        <div className="px-4 pb-5 pt-4 border-t border-emerald-200/60 dark:border-emerald-900/40 space-y-5 bg-white dark:bg-gray-900">
          {/* 1. Target course / lesson / save mode */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {!lockedCourse && (
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t("الدورة", "Course")}
                </label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => handleCourseChange(e.target.value)}
                  className="admin-input"
                  disabled={generating || saving}
                >
                  <option value="">{t("اختر الدورة...", "Select course...")}</option>
                  {courseList.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.titleAr}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                {t("الدرس المستهدف", "Target lesson")}
              </label>
              <select
                value={selectedLessonId}
                onChange={(e) => handleLessonChange(e.target.value)}
                className="admin-input"
                disabled={!effectiveCourseId || generating || saving}
              >
                <option value="">{t("اختبار شامل للدورة (بدون درس محدد)", "Course-level exam (no specific lesson)")}</option>
                {(currentCourse?.lessons ?? []).map((lesson, idx) => {
                  const hasExam = examByLessonId.has(lesson.id);
                  return (
                    <option key={lesson.id} value={lesson.id}>
                      {`${(lesson.orderIndex ?? idx + 1)}. ${lesson.titleAr}${hasExam ? " (لديه اختبار)" : ""}`}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                {t("وجهة الحفظ", "Save destination")}
              </label>
              {linkedExam ? (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {t(
                    `الدرس لديه اختبار «${linkedExam.titleAr}» — ستُضاف الأسئلة الجديدة إليه تلقائيًا.`,
                    `Lesson already has "${linkedExam.titleAr}" — new questions will be appended.`
                  )}
                </div>
              ) : (
                <select
                  value={saveMode}
                  onChange={(e) => {
                    const next = e.target.value as "new" | "append";
                    setSaveMode(next);
                    if (next === "append" && !targetExamId && courseExams[0]) {
                      setTargetExamId(courseExams[0].id);
                    }
                  }}
                  className="admin-input"
                  disabled={!effectiveCourseId || generating || saving}
                >
                  <option value="new">{t("إنشاء اختبار جديد", "Create new exam")}</option>
                  {courseExams.length > 0 && (
                    <option value="append">{t("إضافة إلى اختبار موجود", "Append to existing exam")}</option>
                  )}
                </select>
              )}
            </div>
          </div>

          {!linkedExam && effectiveSaveMode === "append" && courseExams.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                {t("اختر الاختبار المراد إضافة الأسئلة إليه", "Select existing exam")}
              </label>
              <select
                value={targetExamId}
                onChange={(e) => setTargetExamId(e.target.value)}
                className="admin-input"
                disabled={generating || saving}
              >
                {courseExams.map((exam) => (
                  <option key={exam.id} value={exam.id}>
                    {exam.titleAr}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 2. Source mode */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-3 bg-gray-50/60 dark:bg-gray-800/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5">
                <FileText size={14} className="text-emerald-600 dark:text-emerald-400" />
                {t("مصدر الأسئلة", "Question source")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "topic", ar: "من عنوان الدرس فقط", en: "From title" },
                    { id: "text", ar: "من نص / تفريغ / SRT", en: "From text / SRT" },
                    { id: "subtitle", ar: "ملف ترجمة الدرس", en: "Lesson subtitle" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setSourceMode(mode.id);
                      setError("");
                    }}
                    disabled={generating || saving || (mode.id === "subtitle" && !selectedLessonId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                      sourceMode === mode.id
                        ? "bg-emerald-700 text-white"
                        : "bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                    }`}
                  >
                    {t(mode.ar, mode.en)}
                  </button>
                ))}
              </div>
            </div>

            {sourceMode === "text" && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.srt,.vtt,.md,text/plain"
                      className="hidden"
                      onChange={(e) => void handleFileUpload(e)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={generating || saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                    >
                      <Upload size={13} />
                      {t("رفع ملف (.txt / .srt / .vtt)", "Upload (.txt / .srt / .vtt)")}
                    </button>
                    {uploadedFileName && (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400 truncate max-w-[200px]">
                        {uploadedFileName}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-gray-500 dark:text-gray-400" dir="ltr">
                    {sourceText.length.toLocaleString("en-US")} / {MAX_EXAM_SOURCE_CHARS.toLocaleString("en-US")}
                  </span>
                </div>
                <textarea
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  rows={5}
                  disabled={generating || saving}
                  placeholder={t(
                    "الصق تفريغ الدرس، أو ملخصه، أو محتوى ملف SRT/VTT (تُنظَّف التوقيتات تلقائيًا).",
                    "Paste lesson transcript, summary, or SRT/VTT content (timestamps are stripped automatically)."
                  )}
                  className="admin-input resize-y"
                />
              </div>
            )}

            {sourceMode === "subtitle" && (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                {subtitleKnownMissing
                  ? t(
                      "هذا الدرس لا يحتوي على ملف ترجمة مرفق حاليًا — اختر «من نص / تفريغ / SRT» أو «من عنوان الدرس فقط».",
                      "This lesson has no attached subtitle file — pick text or title mode instead."
                    )
                  : t(
                      "سيُقرأ ملف الترجمة المرتبط بهذا الدرس مباشرةً من الخادم وتُزال التوقيتات تلقائيًا.",
                      "The server will read this lesson's attached subtitle file and strip timestamps automatically."
                    )}
              </p>
            )}

            {sourceMode === "topic" && (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                {t(
                  "سيُنشئ الذكاء الاصطناعي الأسئلة استنادًا إلى عنوان الدورة وعنوان الدرس والمحاور الإضافية أدناه (مناسب للشروح والدروس المعروفة بدون تفريغ نصي).",
                  "AI generates questions from the course title, lesson title, and focus notes below."
                )}
              </p>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                {t("محاور التركيز أو تعليمات إضافية للمولّد (اختياري)", "Focus topics / extra instructions (optional)")}
              </label>
              <input
                type="text"
                value={focusInstructions}
                onChange={(e) => setFocusInstructions(e.target.value)}
                disabled={generating || saving}
                placeholder={t(
                  "مثال: ركّز على شروط العبادة والفروق بين الركن والشرط وتجنب الأسئلة التاريخية",
                  "e.g. Focus on key definitions and distinctions; avoid historical dates"
                )}
                className="admin-input"
              />
            </div>
          </div>

          {/* 3. Generation settings */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800 dark:text-gray-200">
              <SlidersHorizontal size={14} className="text-emerald-600 dark:text-emerald-400" />
              {t("إعدادات التوليد", "Generation settings")}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t(`عدد الأسئلة: ${questionCount}`, `Questions: ${questionCount}`)}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={1}
                    max={25}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                    disabled={generating || saving}
                  />
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                    className="admin-input !w-16 text-center !px-1"
                    dir="ltr"
                    disabled={generating || saving}
                  />
                </div>
                <div className="flex gap-1 mt-1.5">
                  {[5, 10, 15, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuestionCount(preset)}
                      disabled={generating || saving}
                      className={`px-2 py-0.5 rounded text-xs font-semibold border ${
                        questionCount === preset
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t("صيغة الأسئلة", "Question format")}
                </label>
                <select
                  value={questionFormat}
                  onChange={(e) => setQuestionFormat(e.target.value as ExamFormat)}
                  className="admin-input"
                  disabled={generating || saving}
                >
                  <option value="mcq">{t("اختيار من متعدد فقط", "MCQ only")}</option>
                  <option value="true_false">{t("صح أو خطأ فقط", "True / False only")}</option>
                  <option value="mixed">{t("مختلط (متعدد + صح/خطأ)", "Mixed (MCQ + T/F)")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t("عدد الخيارات (للمتعدد)", "Options per MCQ")}
                </label>
                <select
                  value={optionsCount}
                  onChange={(e) => setOptionsCount(Number(e.target.value))}
                  className="admin-input"
                  disabled={generating || saving || questionFormat === "true_false"}
                >
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                  <option value={4}>4 ({t("الافتراضي", "default")})</option>
                  <option value={5}>5</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t("مستوى الصعوبة", "Difficulty")}
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as ExamDifficulty)}
                  className="admin-input"
                  disabled={generating || saving}
                >
                  <option value="easy">{t("سهل", "Easy")}</option>
                  <option value="medium">{t("متوسط", "Medium")}</option>
                  <option value="hard">{t("صعب", "Hard")}</option>
                  <option value="mixed">{t("متدرّج (سهل ← صعب)", "Progressive (mixed)")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t("توزيع الدرجات", "Scoring mode")}
                </label>
                <select
                  value={pointsMode}
                  onChange={(e) => setPointsMode(e.target.value as ExamPointsMode)}
                  className="admin-input"
                  disabled={generating || saving}
                >
                  <option value="uniform">{t("درجة موحّدة لكل سؤال", "Uniform points")}</option>
                  <option value="by_difficulty">{t("حسب الصعوبة (×1 / ×2 / ×3)", "By difficulty (1× / 2× / 3×)")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {pointsMode === "uniform" ? t("درجة السؤال", "Points per question") : t("الدرجة الأساسية", "Base points")}
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={defaultPoints}
                  onChange={(e) => setDefaultPoints(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  className="admin-input"
                  dir="ltr"
                  disabled={generating || saving}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t("الضبط بالشكل", "Arabic diacritics")}
                </label>
                <select
                  value={diacriticsMode}
                  onChange={(e) => setDiacriticsMode(e.target.value as ExamDiacritics)}
                  className="admin-input"
                  disabled={generating || saving}
                >
                  <option value="light">{t("ضبط خفيف عند اللبس", "Light (when ambiguous)")}</option>
                  <option value="none">{t("بدون تشكيل", "None")}</option>
                  <option value="full">{t("تشكيل دقيق للشواهد", "Detailed diacritics")}</option>
                </select>
              </div>
            </div>

            {/* Cognitive styles */}
            <div>
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">
                {t("المهارات والأنماط المعرفية المستهدفة", "Target cognitive styles")}
              </p>
              <div className="flex flex-wrap gap-2">
                {STYLE_OPTIONS.map((style) => {
                  const active = questionStyles.includes(style.value);
                  return (
                    <button
                      key={style.value}
                      type="button"
                      onClick={() => toggleStyle(style.value)}
                      disabled={generating || saving}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? "bg-emerald-600/15 border-emerald-500 text-emerald-800 dark:text-emerald-300"
                          : "bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400"
                      }`}
                    >
                      {t(style.ar, style.en)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toggle flags */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs text-gray-700 dark:text-gray-300 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={strictSourceOnly}
                  onChange={(e) => setStrictSourceOnly(e.target.checked)}
                  disabled={generating || saving || sourceMode === "topic"}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("الالتزام الصارم بالمصدر فقط", "Strictly follow source text")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qualityReview}
                  onChange={(e) => setQualityReview(e.target.checked)}
                  disabled={generating || saving}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("مراجعة لمنع تسريب الإجابة", "Auto-review answer leakage")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  disabled={generating || saving}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("خلط ترتيب الخيارات تلقائيًا", "Shuffle option order")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={avoidExisting}
                  onChange={(e) => setAvoidExisting(e.target.checked)}
                  disabled={generating || saving}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("تجنّب تكرار أسئلة الاختبار الحالي", "Avoid existing exam questions")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExplanation}
                  onChange={(e) => setIncludeExplanation(e.target.checked)}
                  disabled={generating || saving}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("إظهار تعليل الإجابة للمراجعة الإدارية", "Include admin explanation")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateEnglish}
                  onChange={(e) => setGenerateEnglish(e.target.checked)}
                  disabled={generating || saving}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("توليد الترجمة الإنجليزية مباشرة", "Generate English directly")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={suggestTitle}
                  onChange={(e) => setSuggestTitle(e.target.checked)}
                  disabled={generating || saving || effectiveSaveMode === "append"}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("اقتراح عنوان الاختبار تلقائيًا", "Suggest exam title automatically")}
              </label>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runGenerate(false)}
              disabled={generating || saving || !effectiveCourseId || (sourceMode === "subtitle" && subtitleKnownMissing)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {generating ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {generating
                ? t("جارٍ توليد الأسئلة...", "Generating questions...")
                : questions.length > 0
                  ? t("إعادة التوليد بالكامل", "Regenerate all")
                  : t("توليد الأسئلة بالذكاء الاصطناعي", "Generate questions with AI")}
            </button>

            {questions.length > 0 && (
              <button
                type="button"
                onClick={() => void runGenerate(true)}
                disabled={generating || saving}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-sm font-semibold transition-colors disabled:opacity-60"
              >
                <RefreshCw size={15} />
                {t("توليد دفعة إضافية", "Generate more")}
              </button>
            )}
          </div>

          {/* 4. Preview & inline editor */}
          {questions.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-gray-200 dark:border-gray-800">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/70 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700 dark:text-gray-200">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <GraduationCap size={15} className="text-emerald-600 dark:text-emerald-400" />
                    {t(
                      `المحدد: ${selectedQuestions.length} / ${questions.length}`,
                      `Selected: ${selectedQuestions.length} / ${questions.length}`
                    )}
                  </span>
                  <span>{t(`مجموع الدرجات: ${totalSelectedPoints}`, `Total marks: ${totalSelectedPoints}`)}</span>
                  <span>
                    {t(
                      `سهل: ${difficultyBreakdown.easy} · متوسط: ${difficultyBreakdown.medium} · صعب: ${difficultyBreakdown.hard}`,
                      `Easy: ${difficultyBreakdown.easy} · Med: ${difficultyBreakdown.medium} · Hard: ${difficultyBreakdown.hard}`
                    )}
                  </span>
                  {lastMeta && (
                    <span className="text-gray-500 dark:text-gray-400" dir="ltr">
                      {lastMeta.model}
                      {lastMeta.reviewed > 0 ? ` · ${lastMeta.reviewed} reviewed` : ""}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(questions.map((q) => q.id))}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    {t("تحديد الكل", "Select all")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    {t("إلغاء التحديد", "Clear")}
                  </button>
                  <button
                    type="button"
                    onClick={shuffleAllOptions}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    <Shuffle size={12} />
                    {t("خلط الخيارات", "Shuffle")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowExplanations((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    {showExplanations ? <EyeOff size={12} /> : <Eye size={12} />}
                    {t("التعليل", "Notes")}
                  </button>
                  <button
                    type="button"
                    onClick={addManualQuestion}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    <Plus size={12} />
                    {t("سؤال يدوي", "Manual")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestions([]);
                      setSelectedIds([]);
                      setLastMeta(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <RotateCcw size={12} />
                    {t("مسح", "Reset")}
                  </button>
                </div>
              </div>

              <div className="space-y-3 max-h-[650px] overflow-y-auto pe-1">
                {questions.map((q, qIndex) => {
                  const isChecked = selectedIds.includes(q.id);
                  const diff = DIFF_META[q.difficulty];
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                        isChecked
                          ? "border-emerald-300 dark:border-emerald-800 bg-white dark:bg-gray-900"
                          : "border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 opacity-70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectQuestion(q.id)}
                            className="w-4 h-4 accent-emerald-600"
                          />
                          <span className="text-xs font-bold text-gray-900 dark:text-white">
                            {t(`سؤال ${qIndex + 1}`, `Q${qIndex + 1}`)}
                          </span>
                          <span className={`text-xs px-2 py-0.5 rounded-full border font-semibold ${diff.cls}`}>
                            {t(diff.ar, diff.en)}
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                            {q.kind === "true_false" ? t("صح/خطأ", "T/F") : t("متعدد", "MCQ")}
                          </span>
                          {q.qualityWarning && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200">
                              <AlertTriangle size={11} />
                              {t("راجع الصياغة", "Check wording")}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                            <span>{t("الدرجة", "Pts")}</span>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={q.points}
                              onChange={(e) =>
                                updateQuestion(q.id, { points: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })
                              }
                              className="admin-input !w-14 !py-1 !px-1 text-center"
                              dir="ltr"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => shuffleOneQuestion(q.id)}
                            title={t("خلط خيارات هذا السؤال", "Shuffle options")}
                            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
                          >
                            <Shuffle size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteQuestion(q.id)}
                            title={t("حذف السؤال من المعاينة", "Remove question")}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <textarea
                        value={q.questionTextAr}
                        onChange={(e) => updateQuestion(q.id, { questionTextAr: e.target.value, qualityWarning: false })}
                        rows={2}
                        placeholder={t("نص السؤال بالعربية", "Question text in Arabic")}
                        className="admin-input resize-y"
                      />

                      {q.questionTextEn && (
                        <input
                          type="text"
                          value={q.questionTextEn}
                          onChange={(e) => updateQuestion(q.id, { questionTextEn: e.target.value })}
                          dir="ltr"
                          placeholder="English translation"
                          className="admin-input text-xs"
                        />
                      )}

                      <div className="space-y-1.5">
                        {q.options.map((opt) => (
                          <div key={opt.id} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct_${q.id}`}
                              checked={opt.isCorrect}
                              onChange={() => setCorrectOption(q.id, opt.id)}
                              className="w-4 h-4 accent-emerald-600 shrink-0"
                              title={t("الإجابة الصحيحة", "Correct option")}
                            />
                            <input
                              type="text"
                              value={opt.optionTextAr}
                              onChange={(e) => updateOption(q.id, opt.id, { optionTextAr: e.target.value })}
                              placeholder={t("نص الخيار", "Option text")}
                              className={`admin-input flex-1 !py-1.5 ${
                                opt.isCorrect ? "!border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20" : ""
                              }`}
                            />
                            {opt.isCorrect && (
                              <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                            )}
                            {q.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() => removeOption(q.id, opt.id)}
                                className="p-1 text-gray-400 hover:text-red-600 shrink-0"
                                title={t("حذف الخيار", "Remove option")}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        ))}
                        {q.options.length < 6 && q.kind !== "true_false" && (
                          <button
                            type="button"
                            onClick={() => addOption(q.id)}
                            className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline mt-1"
                          >
                            <Plus size={12} />
                            {t("إضافة خيار", "Add option")}
                          </button>
                        )}
                      </div>

                      {showExplanations && q.explanation && (
                        <p className="text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-800/70 rounded-lg px-2.5 py-1.5">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {t("تعليل للمراجعة: ", "Review note: ")}
                          </span>
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Save box */}
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-3">
                {effectiveSaveMode === "new" && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                        {t("عنوان الاختبار (بالعربية)", "Exam title (Arabic)")}
                      </label>
                      <input
                        type="text"
                        value={titleAr}
                        onChange={(e) => setTitleAr(e.target.value)}
                        placeholder={
                          currentLesson
                            ? `اختبار ${currentLesson.titleAr}`
                            : currentCourse
                              ? `اختبار ${currentCourse.titleAr}`
                              : ""
                        }
                        className="admin-input"
                        disabled={saving}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                        {t("درجة النجاح (%)", "Pass score (%)")}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={passingScore}
                        onChange={(e) => setPassingScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className="admin-input"
                        dir="ltr"
                        disabled={saving}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                        {t("عدد المحاولات", "Max attempts")}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={maxAttempts}
                        onChange={(e) => setMaxAttempts(Math.max(1, Number(e.target.value) || 1))}
                        className="admin-input"
                        dir="ltr"
                        disabled={saving}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-gray-600 dark:text-gray-300">
                    {effectiveSaveMode === "append"
                      ? t(
                          `ستُضاف ${selectedQuestions.length} سؤالًا (${totalSelectedPoints} درجة) إلى الاختبار المحدد.`,
                          `${selectedQuestions.length} question(s) (${totalSelectedPoints} pts) will be appended.`
                        )
                      : t(
                          `سيُنشأ اختبار جديد بـ ${selectedQuestions.length} سؤالًا (${totalSelectedPoints} درجة).`,
                          `A new exam with ${selectedQuestions.length} question(s) (${totalSelectedPoints} pts) will be created.`
                        )}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || generating || selectedQuestions.length === 0}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    {saving
                      ? t("جارٍ الحفظ والترجمة...", "Saving...")
                      : effectiveSaveMode === "append"
                        ? t(`إضافة الأسئلة إلى الاختبار (${selectedQuestions.length})`, `Append questions (${selectedQuestions.length})`)
                        : t(`حفظ الاختبار (${selectedQuestions.length})`, `Save exam (${selectedQuestions.length})`)}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}