"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Link2,
  Loader2,
  Paperclip,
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
  pointsForDifficulty,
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
import {
  MAX_SOURCE_FILES_PER_EXAM,
  MAX_SOURCE_FILE_BYTES,
  MAX_TRANSCRIPT_SAVE_CHARS,
  SOURCE_FILE_ACCEPT,
  detectSourceUploadMime,
  formatFileSize,
  isTextSourceFile,
  type IncomingSourceFileMeta,
  type SavedExamSourceFile,
  type SavedExamSourcePayload,
} from "@/lib/exam-sources";
import { uploadExamSourceFile } from "@/lib/exam-sources-client";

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

export type AiGeneratorPresetTarget = {
  courseId: string;
  lessonId: string | null;
  examId: string;
  nonce: number;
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
  presetTarget = null,
  onSaved,
  notify,
}: {
  courses?: AiCourseOption[];
  exams: AiExamOption[];
  lockedCourse?: AiCourseOption;
  defaultOpen?: boolean;
  presetTarget?: AiGeneratorPresetTarget | null;
  onSaved: (examId?: string) => Promise<void>;
  notify: Notify;
}) {
  const { t } = useLang();
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadedExamRef = useRef<string>("");
  const previewRef = useRef<HTMLDivElement>(null);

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
  const [focusInstructions, setFocusInstructions] = useState("");
  const [saveSourcesWithExam, setSaveSourcesWithExam] = useState(true);

  // Inline Gemini share / paste import state
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [geminiTab, setGeminiTab] = useState<"link" | "paste">("link");
  const [geminiUrl, setGeminiUrl] = useState("");
  const [geminiRawText, setGeminiRawText] = useState("");
  const [geminiApplySettings, setGeminiApplySettings] = useState(true);
  const [geminiInsertMode, setGeminiInsertMode] = useState<"replace" | "append">("replace");
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiLoadingTranscript, setGeminiLoadingTranscript] = useState(false);
  const [geminiError, setGeminiError] = useState("");
  const [geminiWarnings, setGeminiWarnings] = useState<string[]>([]);

  // Pending & persisted files
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [savedFiles, setSavedFiles] = useState<SavedExamSourceFile[]>([]);
  const [loadingSavedSource, setLoadingSavedSource] = useState(false);
  const [savingSourceOnly, setSavingSourceOnly] = useState(false);
  const [loadedSourceNotice, setLoadedSourceNotice] = useState("");
  const [deletingSavedFileId, setDeletingSavedFileId] = useState("");
  const [loadingSavedFileId, setLoadingSavedFileId] = useState("");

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

  const missingAnswerCount = useMemo(
    () => selectedQuestions.filter((q) => q.options.filter((o) => o.isCorrect).length !== 1).length,
    [selectedQuestions]
  );

  // Apply external jump preset (from exams list / exam detail panel)
  useEffect(() => {
    if (!presetTarget) return;
    const id = window.setTimeout(() => {
      loadedExamRef.current = "";
      setOpen(true);
    if (!lockedCourse) setSelectedCourseId(presetTarget.courseId);
    setSelectedLessonId(presetTarget.lessonId ?? "");
    setSaveMode("append");
    setTargetExamId(presetTarget.examId);
    setError("");
    window.setTimeout(() => {
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  
    }, 0);
    return () => window.clearTimeout(id);
  }, [presetTarget, lockedCourse]);

  // Auto-load saved transcript & files whenever an existing exam is targeted
  useEffect(() => {
    if (!open || effectiveSaveMode !== "append" || !effectiveTargetExamId) {
      if (effectiveSaveMode !== "append") {
        window.setTimeout(() => {
          loadedExamRef.current = "";
          setSavedFiles([]);
          setLoadedSourceNotice("");
        }, 0);
      }
      return;
    }

    if (loadedExamRef.current === effectiveTargetExamId) return;
    loadedExamRef.current = effectiveTargetExamId;
    let cancelled = false;

    void (async () => {
      setLoadingSavedSource(true);
      setLoadedSourceNotice("");
      try {
        const res = await fetch(`/api/admin/exams/${effectiveTargetExamId}/sources`);
        if (!res.ok) return;
        const data = (await res.json()) as SavedExamSourcePayload;
        if (cancelled) return;
        setSavedFiles(data.files ?? []);
        if (data.transcriptText && data.transcriptText.trim().length > 0) {
          setSourceText(data.transcriptText);
          setSourceMode("text");
        }
        if (data.focusInstructions) {
          setFocusInstructions(data.focusInstructions);
        }
        if ((data.transcriptText && data.transcriptText.trim()) || (data.files && data.files.length > 0)) {
          setLoadedSourceNotice(
            t(
              "تم تحميل النص المفرغ والملفات المحفوظة لهذا الاختبار تلقائيًا.",
              "Loaded this exam's saved transcript and files automatically."
            )
          );
        }
      } catch {
        // non-blocking
      } finally {
        if (!cancelled) setLoadingSavedSource(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, effectiveSaveMode, effectiveTargetExamId, t]);

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    setSelectedLessonId("");
    setTargetExamId("");
    setSaveMode("new");
    setSavedFiles([]);
    setLoadedSourceNotice("");
    loadedExamRef.current = "";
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
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;

    const totalFiles = savedFiles.length + pendingFiles.length + picked.length;
    if (totalFiles > MAX_SOURCE_FILES_PER_EXAM) {
      setError(
        t(
          `الحد الأقصى هو ${MAX_SOURCE_FILES_PER_EXAM} ملفًا لكل اختبار.`,
          `Maximum ${MAX_SOURCE_FILES_PER_EXAM} files per exam.`
        )
      );
      return;
    }

    const accepted: File[] = [];
    for (const file of picked) {
      if (!detectSourceUploadMime(file.name)) {
        setError(
          t(
            `صيغة الملف «${file.name}» غير مدعومة. الصيغ المدعومة: .txt, .srt, .vtt, .md, .pdf`,
            `Unsupported file type: ${file.name}.`
          )
        );
        return;
      }
      if (file.size <= 0 || file.size > MAX_SOURCE_FILE_BYTES) {
        setError(
          t(
            `حجم الملف «${file.name}» غير صالح (الحد الأقصى 25 MB).`,
            `Invalid file size for ${file.name} (max 25 MB).`
          )
        );
        return;
      }
      accepted.push(file);
    }

    setPendingFiles((prev) => [...prev, ...accepted]);
    setError("");

    // Auto-populate the transcript textarea if currently empty and a text/SRT/VTT/MD file was uploaded
    if (!sourceText.trim()) {
      const firstTextFile = accepted.find((f) => isTextSourceFile(f.name, f.type));
      if (firstTextFile) {
        try {
          const raw = await firstTextFile.text();
          const cleaned = stripSubtitleFormatting(raw).slice(0, MAX_TRANSCRIPT_SAVE_CHARS);
          if (cleaned.length >= 10) {
            setSourceText(cleaned);
            setSourceMode("text");
          }
        } catch {
          // ignore local text read error; file is still queued for upload
        }
      }
    }
  };

  const loadPendingFileIntoText = async (file: File) => {
    try {
      const raw = await file.text();
      const cleaned = stripSubtitleFormatting(raw).slice(0, MAX_TRANSCRIPT_SAVE_CHARS);
      if (cleaned.length < 10) {
        setError(t("الملف قصير جدًا أو لا يحتوي على نص قابل للاستخدام.", "File has no usable text."));
        return;
      }
      setSourceText(cleaned);
      setSourceMode("text");
      setError("");
    } catch {
      setError(t("تعذر قراءة الملف المختار.", "Could not read selected file."));
    }
  };

  const loadSavedFileIntoText = async (file: SavedExamSourceFile) => {
    setLoadingSavedFileId(file.id);
    try {
      let raw = file.extractedText ?? "";
      if (!raw) {
        const res = await fetch(file.fileUrl);
        if (!res.ok) throw new Error(t("تعذر قراءة الملف من التخزين.", "Could not fetch saved file."));
        raw = await res.text();
      }
      const cleaned = stripSubtitleFormatting(raw).slice(0, MAX_TRANSCRIPT_SAVE_CHARS);
      if (!cleaned) {
        notify(t("الملف فارغ.", "File is empty."), "warning");
        return;
      }
      setSourceText(cleaned);
      setSourceMode("text");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر تحميل نص الملف.", "Could not load file text."));
    } finally {
      setLoadingSavedFileId("");
    }
  };

  const removeSavedFile = async (file: SavedExamSourceFile) => {
    if (!effectiveTargetExamId) return;
    if (!window.confirm(`${t("حذف الملف المحفوظ", "Delete saved file")} "${file.fileName}"؟`)) return;
    setDeletingSavedFileId(file.id);
    try {
      const res = await fetch(
        `/api/admin/exams/${effectiveTargetExamId}/sources/files/${file.id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? t("تعذر حذف الملف.", "Could not delete file."));
      }
      setSavedFiles((prev) => prev.filter((item) => item.id !== file.id));
      notify(t("تم حذف الملف المرفق.", "Saved file deleted."), "success");
      await onSaved(effectiveTargetExamId);
    } catch (err) {
      notify(err instanceof Error ? err.message : t("تعذر حذف الملف.", "Could not delete file."), "error");
    } finally {
      setDeletingSavedFileId("");
    }
  };

  const uploadPendingFilesList = async (): Promise<IncomingSourceFileMeta[]> => {
    const uploaded: IncomingSourceFileMeta[] = [];
    for (const file of pendingFiles) {
      uploaded.push(await uploadExamSourceFile(file));
    }
    return uploaded;
  };

  const saveSourceOnlyToExistingExam = async () => {
    if (effectiveSaveMode !== "append" || !effectiveTargetExamId) return;
    setSavingSourceOnly(true);
    setError("");
    try {
      const uploadedFiles = pendingFiles.length > 0 ? await uploadPendingFilesList() : [];

      const metaRes = await fetch(`/api/admin/exams/${effectiveTargetExamId}/sources`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceMode,
          transcriptText: sourceText,
          focusInstructions,
        }),
      });
      const metaData = (await metaRes.json().catch(() => null)) as (SavedExamSourcePayload & { error?: string }) | null;
      if (!metaRes.ok || !metaData) {
        throw new Error(metaData?.error ?? t("تعذر حفظ النص المفرغ.", "Could not save transcript."));
      }

      let latestFiles = metaData.files ?? [];
      if (uploadedFiles.length > 0) {
        const fileRes = await fetch(`/api/admin/exams/${effectiveTargetExamId}/sources/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ files: uploadedFiles }),
        });
        const fileData = (await fileRes.json().catch(() => null)) as (SavedExamSourcePayload & { error?: string }) | null;
        if (!fileRes.ok || !fileData) {
          throw new Error(fileData?.error ?? t("تعذر تسجيل الملفات المرفوعة.", "Could not register uploaded files."));
        }
        latestFiles = fileData.files ?? latestFiles;
      }

      setSavedFiles(latestFiles);
      setPendingFiles([]);
      notify(t("تم حفظ النص المفرغ والملفات في هذا الاختبار.", "Transcript and files saved to this exam."), "success");
      await onSaved(effectiveTargetExamId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("تعذر حفظ المصدر.", "Could not save source.");
      setError(msg);
      notify(msg, "error");
    } finally {
      setSavingSourceOnly(false);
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

  const runFetchGeminiTranscript = async () => {
    setGeminiError("");
    setError("");
    if (!geminiUrl.trim()) {
      setGeminiError(t("ألصق رابط مشاركة Gemini أولًا.", "Paste a Gemini share link first."));
      return;
    }
    setGeminiLoadingTranscript(true);
    try {
      const response = await fetch("/api/admin/exams/import-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: geminiUrl.trim(), action: "transcript" }),
      });
      const data = (await response.json().catch(() => null)) as {
        transcriptText?: string;
        error?: string;
        code?: string;
      } | null;
      if (!response.ok || !data?.transcriptText) {
        const msg = data?.error ?? t("تعذر جلب نص الرابط.", "Could not fetch link transcript.");
        setGeminiError(msg);
        if (data?.code === "FETCH_FAILED" || data?.code === "EMPTY_CONTENT") {
          setGeminiTab("paste");
        }
        return;
      }
      setSourceText(data.transcriptText.slice(0, MAX_TRANSCRIPT_SAVE_CHARS));
      setSourceMode("text");
      setGeminiOpen(false);
      notify(
        t(
          "تم تحميل نص رابط Gemini في حقل التفريغ. عدّل الإعدادات كما تريد ثم اضغط توليد الأسئلة.",
          "Loaded the Gemini transcript. Adjust any settings and generate questions."
        ),
        "success"
      );
    } catch {
      setGeminiError(t("حدث خطأ في الاتصال بالخادم.", "Network error while contacting the server."));
    } finally {
      setGeminiLoadingTranscript(false);
    }
  };

  const runGeminiImport = async () => {
    setGeminiError("");
    setError("");
    if (geminiTab === "link" && !geminiUrl.trim()) {
      setGeminiError(t("ألصق رابط مشاركة Gemini أولًا.", "Paste a Gemini share link first."));
      return;
    }
    if (geminiTab === "paste" && !geminiRawText.trim()) {
      setGeminiError(t("ألصق نص الاختبار أو JSON أولًا.", "Paste the quiz text or JSON first."));
      return;
    }
    setGeminiLoading(true);
    try {
      const response = await fetch("/api/admin/exams/import-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(geminiTab === "link" ? { url: geminiUrl.trim() } : { rawText: geminiRawText.trim() }),
          action: "parse",
          applyPointsSettings: geminiApplySettings,
          pointsMode,
          defaultPoints,
          includeExplanation,
          generateEnglish,
          suggestTitle,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        code?: string;
        parser?: string;
        suggestedTitleAr?: string | null;
        suggestedTitleEn?: string | null;
        transcriptText?: string;
        warnings?: string[];
        questions?: Array<{
          id?: string;
          questionTextAr: string;
          questionTextEn?: string;
          kind?: "mcq" | "true_false";
          difficulty?: "easy" | "medium" | "hard";
          points: number;
          explanation?: string;
          qualityWarning?: boolean;
          options: Array<{ id?: string; optionTextAr: string; optionTextEn?: string; isCorrect: boolean }>;
        }>;
      } | null;
      if (!response.ok || !Array.isArray(data?.questions) || data.questions.length === 0) {
        const msg = data?.error ?? t("تعذر استخراج الأسئلة من Gemini.", "Could not import questions from Gemini.");
        setGeminiError(msg);
        if (geminiTab === "link" && (data?.code === "FETCH_FAILED" || data?.code === "EMPTY_CONTENT")) {
          setGeminiTab("paste");
        }
        return;
      }

      const importedDrafts: DraftAiQuestion[] = data.questions.map((q) => {
        const opts = q.options.map((o) => ({
          id: localId("go"),
          optionTextAr: o.optionTextAr,
          optionTextEn: o.optionTextEn ?? "",
          isCorrect: Boolean(o.isCorrect),
        }));
        const finalOpts = geminiApplySettings && shuffleOptions ? shuffleQuestionOptions(opts, true) : opts;
        const diff = q.difficulty === "easy" || q.difficulty === "hard" ? q.difficulty : "medium";
        const kind: "mcq" | "true_false" = q.kind === "true_false" || isTrueFalsePair(finalOpts) ? "true_false" : "mcq";
        return {
          id: localId("gq"),
          questionTextAr: q.questionTextAr,
          questionTextEn: q.questionTextEn ?? "",
          kind,
          difficulty: diff,
          points: Math.max(1, Math.min(100, Math.round(q.points || defaultPoints))),
          explanation: q.explanation ?? "",
          qualityWarning: Boolean(q.qualityWarning),
          options: finalOpts,
        };
      });

      const shouldAppend = questions.length > 0 && geminiInsertMode === "append";
      if (shouldAppend) {
        setQuestions((prev) => [...prev, ...importedDrafts]);
        setSelectedIds((prev) => [...prev, ...importedDrafts.map((q) => q.id)]);
      } else {
        setQuestions(importedDrafts);
        setSelectedIds(importedDrafts.map((q) => q.id));
        if (suggestTitle && data.suggestedTitleAr && (!titleAr.trim() || titleAr.startsWith("اختبار "))) {
          setTitleAr(data.suggestedTitleAr);
        }
        if (suggestTitle && data.suggestedTitleEn) {
          setTitleEn(data.suggestedTitleEn);
        }
      }

      if (data.transcriptText && data.transcriptText.trim().length > 0 && !sourceText.trim()) {
        setSourceText(data.transcriptText.slice(0, MAX_TRANSCRIPT_SAVE_CHARS));
        setSourceMode("text");
      }

      setGeminiWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setLastMeta({
        model: data.parser === "json" ? "gemini-json" : `import · ${data.parser ?? "ai"}`,
        reviewed: 0,
        chars: (data.transcriptText ?? "").length,
      });

      const missing = importedDrafts.filter((q) => q.options.filter((o) => o.isCorrect).length !== 1).length;
      notify(
        missing > 0
          ? t(
              `تم استيراد ${importedDrafts.length} سؤالًا (${missing} يحتاج تحديد الإجابة الصحيحة يدويًا).`,
              `Imported ${importedDrafts.length} questions (${missing} missing an answer).`
            )
          : t(
              `تم استيراد ${importedDrafts.length} سؤالًا إلى المعاينة — عدّل الإعدادات ثم احفظ الاختبار.`,
              `Imported ${importedDrafts.length} questions into preview — adjust settings and save.`
            ),
        missing > 0 ? "warning" : "success"
      );

      window.setTimeout(() => {
        previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch {
      setGeminiError(t("حدث خطأ في الاتصال بالخادم.", "Network error while contacting the server."));
    } finally {
      setGeminiLoading(false);
    }
  };

  const applyScoringToCurrentQuestions = () => {
    setQuestions((prev) =>
      prev.map((q) => ({
        ...q,
        points: pointsForDifficulty(q.difficulty, pointsMode, defaultPoints),
      }))
    );
    notify(
      t("تم تطبيق إعدادات توزيع الدرجات على جميع الأسئلة الحالية.", "Applied current scoring settings to all questions."),
      "success"
    );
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
      let aiSourcePayload:
        | {
            sourceMode?: ExamSourceMode;
            transcriptText?: string;
            focusInstructions?: string;
            files?: IncomingSourceFileMeta[];
          }
        | undefined;

      if (saveSourcesWithExam) {
        const uploadedFiles = pendingFiles.length > 0 ? await uploadPendingFilesList() : [];
        const hasText = sourceText.trim().length > 0;
        const hasFocus = focusInstructions.trim().length > 0;
        if (hasText || hasFocus || uploadedFiles.length > 0) {
          aiSourcePayload = {
            sourceMode,
            transcriptText: hasText ? sourceText : undefined,
            focusInstructions: hasFocus ? focusInstructions : undefined,
            files: uploadedFiles.length > 0 ? uploadedFiles : undefined,
          };
        }
      }

      let savedExamId: string | undefined;
      let trFallback = false;

      if (effectiveSaveMode === "append") {
        const response = await fetch(`/api/admin/exams/${effectiveTargetExamId}/questions/bulk`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questions: payloadQuestions,
            aiSource: aiSourcePayload,
          }),
        });
        const data = (await response.json().catch(() => null)) as
          | { createdCount?: number; examId?: string; translationFallbackCount?: number; error?: string }
          | null;
        if (!response.ok) {
          throw new Error(data?.error ?? t("تعذر إضافة الأسئلة إلى الاختبار.", "Could not append questions."));
        }
        savedExamId = data?.examId ?? effectiveTargetExamId;
        trFallback = (data?.translationFallbackCount ?? 0) > 0;
        setPendingFiles([]);
        if (aiSourcePayload?.files && aiSourcePayload.files.length > 0) {
          loadedExamRef.current = "";
        }
        notify(
          t(
            `تمت إضافة ${data?.createdCount ?? payloadQuestions.length} سؤالًا${aiSourcePayload ? " وحُفظ المصدر" : ""}${trFallback ? " (تُؤجّلت ترجمة بعض النصوص)." : "."}`,
            `Added ${data?.createdCount ?? payloadQuestions.length} question(s)${aiSourcePayload ? " and saved source" : ""}${trFallback ? " (some translations fell back)." : "."}`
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
            aiSource: aiSourcePayload,
          }),
        });
        const data = (await response.json().catch(() => null)) as { id?: string; error?: string } | null;
        if (!response.ok) {
          throw new Error(data?.error ?? t("تعذر إنشاء الاختبار.", "Could not create exam."));
        }
        savedExamId = data?.id;
        trFallback = response.headers.get("X-Siraj-Translation-Fallback") === "true";
        setPendingFiles([]);
        setSourceText("");
        setFocusInstructions("");
        setTitleAr("");
        setTitleEn("");
        setGeminiUrl("");
        setGeminiRawText("");
        setGeminiError("");
        notify(
          t(
            `تم إنشاء الاختبار وحفظ ${payloadQuestions.length} سؤالًا${aiSourcePayload ? " مع النص المفرغ/الملفات" : ""}${trFallback ? " (بعض الترجمات تحتاج إكمالًا)." : "."}`,
            `Exam created with ${payloadQuestions.length} question(s)${aiSourcePayload ? " and saved source" : ""}${trFallback ? " (some translations need backfill)." : "."}`
          ),
          trFallback ? "warning" : "success"
        );
      }

      setQuestions([]);
      setSelectedIds([]);
      setLastMeta(null);
      setGeminiWarnings([]);
      await onSaved(savedExamId);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("تعذر حفظ الاختبار.", "Could not save exam.");
      setError(message);
      notify(message, "error");
    } finally {
      setSaving(false);
    }
  };

  const busy = generating || saving || savingSourceOnly || geminiLoading || geminiLoadingTranscript;

  return (
    <div
      ref={rootRef}
      className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 overflow-hidden scroll-mt-24"
    >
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
                "توليد أسئلة اختيار من متعدد وصواب/خطأ مع حفظ النص المفرغ والملفات المرفوعة لإعادة الاستخدام.",
                "Generate MCQ and true/false questions while saving transcripts and uploaded files for reuse."
              )}
            </p>
          </div>
        </div>
        {open ? <ChevronUp size={18} className="shrink-0 text-gray-500" /> : <ChevronDown size={18} className="shrink-0 text-gray-500" />}
      </button>

      {open && (
        <div className="px-4 pb-5 pt-4 border-t border-emerald-200/60 dark:border-emerald-900/40 space-y-5 bg-white dark:bg-gray-900">
          {/* 1. Target course / lesson / save mode */}
          <div className="grid sm:grid-cols-2 lg:grid min-w-0-cols-3 gap-3">
            {!lockedCourse && (
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t("الدورة", "Course")}
                </label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => handleCourseChange(e.target.value)}
                  className="admin-input"
                  disabled={busy}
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
                disabled={!effectiveCourseId || busy}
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
                    `الدرس لديه اختبار «${linkedExam.titleAr}» — سيُستخدم هذا الاختبار تلقائيًا.`,
                    `Lesson already has "${linkedExam.titleAr}" — linked automatically.`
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
                  disabled={!effectiveCourseId || busy}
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
                {t("اختر الاختبار المراد إضافة الأسئلة إليه أو إعادة استخدام مصدره", "Select existing exam")}
              </label>
              <select
                value={targetExamId}
                onChange={(e) => setTargetExamId(e.target.value)}
                className="admin-input"
                disabled={busy}
              >
                {courseExams.map((exam) => (
                  <option key={exam.id} value={exam.id}>
                    {exam.titleAr}
                  </option>
                ))}
              </select>
            </div>
          )}

          {loadingSavedSource && (
            <div className="flex min-w-0 items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <Loader2 size={14} className="animate-spin" />
              {t("جارٍ تحميل النص المفرغ والملفات المحفوظة...", "Loading saved transcript and files...")}
            </div>
          )}

          {loadedSourceNotice && !loadingSavedSource && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {loadedSourceNotice}
            </div>
          )}

          {/* 2. Source mode + Persistent files & transcript */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-3 bg-gray-50/60 dark:bg-gray-800/30">
            <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5">
                <FileText size={14} className="text-emerald-600 dark:text-emerald-400" />
                {t("مصدر الأسئلة (النص المفرغ والملفات)", "Question source (transcript & files)")}
              </span>
              <div className="flex flex min-w-0-wrap gap-1.5">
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
                      setGeminiOpen(false);
                      setGeminiError("");
                      setSourceMode(mode.id);
                      setError("");
                    }}
                    disabled={busy || (mode.id === "subtitle" && !selectedLessonId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                      !geminiOpen && sourceMode === mode.id
                        ? "bg-emerald-700 text-white"
                        : "bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                    }`}
                  >
                    {t(mode.ar, mode.en)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setGeminiOpen(true);
                    setGeminiError("");
                    setError("");
                  }}
                  disabled={busy}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                    geminiOpen
                      ? "bg-indigo-600 text-white"
                      : "bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/60"
                  }`}
                >
                  <Link2 size={13} />
                  {t("من رابط Gemini / لصق", "Gemini link / paste")}
                </button>
              </div>
            </div>

            {!geminiOpen && sourceMode === "text" && (
              <div className="space-y-2">
                <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
                  <span className="text-xs text-gray-600 dark:text-gray-400">
                    {sourceText.length > MAX_EXAM_SOURCE_CHARS
                      ? t(
                          `سيُحفظ النص كاملًا، وتُرسل أول ${MAX_EXAM_SOURCE_CHARS.toLocaleString("en-US")} حرف للتوليد في كل مرة.`,
                          `Full text is saved; first ${MAX_EXAM_SOURCE_CHARS.toLocaleString("en-US")} chars are sent per generation.`
                        )
                      : t("تُنظّف التوقيتات تلقائيًا عند التوليد.", "Timestamps are stripped automatically on generation.")}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400" dir="ltr">
                    {sourceText.length.toLocaleString("en-US")} / {MAX_TRANSCRIPT_SAVE_CHARS.toLocaleString("en-US")}
                  </span>
                </div>
                <textarea
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  rows={5}
                  disabled={busy}
                  placeholder={t(
                    "الصق تفريغ الدرس، أو ملخصه، أو محتوى ملف SRT/VTT.",
                    "Paste lesson transcript, summary, or SRT/VTT content."
                  )}
                  className="admin-input resize-y"
                />
              </div>
            )}

            {!geminiOpen && sourceMode === "subtitle" && (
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

            {!geminiOpen && sourceMode === "topic" && (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                {t(
                  "سيُنشئ الذكاء الاصطناعي الأسئلة استنادًا إلى عنوان الدورة وعنوان الدرس والمحاور الإضافية أدناه.",
                  "AI generates questions from the course title, lesson title, and focus notes below."
                )}
              </p>
            )}

            {geminiOpen && (
              <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 space-y-3">
                <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
                  <div className="inline-flex min-w-0 gap-1 p-0.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
                    <button
                      type="button"
                      onClick={() => { setGeminiTab("link"); setGeminiError(""); }}
                      disabled={busy}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                        geminiTab === "link"
                          ? "bg-indigo-600 text-white"
                          : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                      }`}
                    >
                      <Link2 size={12} />
                      {t("رابط مشاركة Gemini", "Gemini share link")}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setGeminiTab("paste"); setGeminiError(""); }}
                      disabled={busy}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                        geminiTab === "paste"
                          ? "bg-indigo-600 text-white"
                          : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                      }`}
                    >
                      <FileText size={12} />
                      {t("لصق نص / JSON", "Paste text / JSON")}
                    </button>
                  </div>
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    {t(
                      "استخرج الأسئلة للمعاينة مع كامل إعدادات اللوحة، أو اجلب النص للتوليد من جديد.",
                      "Import questions into preview with full settings, or load transcript to regenerate."
                    )}
                  </p>
                </div>

                {geminiTab === "link" ? (
                  <div className="space-y-1.5">
                    <input
                      type="url"
                      dir="ltr"
                      value={geminiUrl}
                      onChange={(e) => setGeminiUrl(e.target.value)}
                      disabled={busy}
                      placeholder="https://share.gemini.google/..."
                      className="admin-input font-mono text-xs sm:text-sm"
                    />
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t(
                        "يجب أن يكون الرابط عامًا. إن تعذّر جلبه من الخادم يمكنك اللصق مباشرة في تبويب «لصق نص / JSON».",
                        "The link must be public. If fetching fails, switch to the paste tab."
                      )}
                    </p>
                  </div>
                ) : (
                  <textarea
                    rows={6}
                    value={geminiRawText}
                    onChange={(e) => setGeminiRawText(e.target.value)}
                    disabled={busy}
                    placeholder={t(
                      "ألصق الأسئلة والخيارات مع الإجابات الصحيحة، أو كود JSON جاهز...",
                      "Paste quiz questions, options, and answers, or clean JSON..."
                    )}
                    className="admin-input text-xs sm:text-sm resize-y leading-relaxed"
                  />
                )}

                <div className="flex flex min-w-0-wrap items-center justify-between gap-3 text-xs text-gray-700 dark:text-gray-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={geminiApplySettings}
                      onChange={(e) => setGeminiApplySettings(e.target.checked)}
                      disabled={busy}
                      className="w-4 h-4 accent-indigo-600"
                    />
                    {t(
                      "تطبيق إعدادات الدرجات والخلط من اللوحة عند الاستخراج",
                      "Apply panel scoring & shuffle settings on import"
                    )}
                  </label>

                  {questions.length > 0 && (
                    <div className="flex min-w-0 items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="ai-gemini-insert-mode"
                          checked={geminiInsertMode === "replace"}
                          onChange={() => setGeminiInsertMode("replace")}
                          className="accent-indigo-600"
                        />
                        {t("استبدال المعاينة", "Replace preview")}
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="ai-gemini-insert-mode"
                          checked={geminiInsertMode === "append"}
                          onChange={() => setGeminiInsertMode("append")}
                          className="accent-indigo-600"
                        />
                        {t("إضافة للأسئلة الحالية", "Append to preview")}
                      </label>
                    </div>
                  )}
                </div>

                {geminiError && (
                  <div className="flex min-w-0 items-start gap-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>{geminiError}</span>
                  </div>
                )}

                <div className="flex flex min-w-0-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runGeminiImport()}
                    disabled={busy}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {geminiLoading ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                    {geminiLoading
                      ? t("جارٍ الاستخراج...", "Importing...")
                      : t("استخراج الأسئلة للمعاينة", "Import questions to preview")}
                  </button>

                  {geminiTab === "link" && (
                    <button
                      type="button"
                      onClick={() => void runFetchGeminiTranscript()}
                      disabled={busy}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-gray-900 border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60"
                    >
                      {geminiLoadingTranscript ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                      {geminiLoadingTranscript
                        ? t("جارٍ جلب النص...", "Fetching text...")
                        : t("جلب النص للتوليد بالإعدادات", "Load text to generate with settings")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* File uploader & attached/pending files list */}
            <div className="pt-2 border-t border-gray-200/70 dark:border-gray-700/60 space-y-2">
              <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex min-w-0-wrap">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={SOURCE_FILE_ACCEPT}
                    className="hidden"
                    onChange={(e) => void handleFileUpload(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy || savedFiles.length + pendingFiles.length >= MAX_SOURCE_FILES_PER_EXAM}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50"
                  >
                    <Upload size={13} />
                    {t("إرفاق ملفات (.txt / .srt / .vtt / .md / .pdf)", "Attach files (.txt / .srt / .vtt / .md / .pdf)")}
                  </button>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {t("تُحفظ الملفات النصية وPDF مع الاختبار (PDF كمرجع مرفق دون استخراج نص تلقائي).", "Saved with the exam (PDF stored as reference).")}
                  </span>
                </div>
              </div>

              {pendingFiles.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    {t(`ملفات جاهزة للرفع والحفظ (${pendingFiles.length}):`, `Queued to upload & save (${pendingFiles.length}):`)}
                  </p>
                  {pendingFiles.map((file, idx) => (
                    <div
                      key={`${file.name}_${file.size}_${idx}`}
                      className="flex flex min-w-0-wrap items-center justify-between gap-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 px-3 py-1.5 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <Paperclip size={13} className="text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="truncate max-w-[220px] font-medium text-gray-900 dark:text-white">{file.name}</span>
                        <span className="text-gray-500 shrink-0" dir="ltr">{formatFileSize(file.size)}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isTextSourceFile(file.name, file.type) && (
                          <button
                            type="button"
                            onClick={() => void loadPendingFileIntoText(file)}
                            className="px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/25"
                          >
                            {t("تحميل النص", "Load text")}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          aria-label={t("إزالة", "Remove")}
                        >
                          <Trash2 size={12} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {savedFiles.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {t(`الملفات المحفوظة لهذا الاختبار (${savedFiles.length}):`, `Saved files for this exam (${savedFiles.length}):`)}
                  </p>
                  {savedFiles.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex min-w-0-wrap items-center justify-between gap-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-3 py-1.5 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <FileText size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate max-w-[220px] font-medium text-gray-900 dark:text-white">{file.fileName}</span>
                        <span className="text-gray-500 shrink-0" dir="ltr">{formatFileSize(file.sizeBytes)}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isTextSourceFile(file.fileName, file.mimeType) && (
                          <button
                            type="button"
                            onClick={() => void loadSavedFileIntoText(file)}
                            disabled={loadingSavedFileId === file.id}
                            className="px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/25 disabled:opacity-50"
                          >
                            {loadingSavedFileId === file.id ? t("جارٍ التحميل...", "Loading...") : t("تحميل النص", "Load text")}
                          </button>
                        )}
                        <a
                          href={file.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                        >
                          <ExternalLink size={11} />
                          {t("فتح", "Open")}
                        </a>
                        <button
                          type="button"
                          onClick={() => void removeSavedFile(file)}
                          disabled={deletingSavedFileId === file.id}
                          className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                          aria-label={t("حذف الملف", "Delete file")}
                        >
                          {deletingSavedFileId === file.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                {t("محاور التركيز أو تعليمات إضافية للمولّد (اختياري)", "Focus topics / extra instructions (optional)")}
              </label>
              <input
                type="text"
                value={focusInstructions}
                onChange={(e) => setFocusInstructions(e.target.value)}
                disabled={busy}
                placeholder={t(
                  "مثال: ركّز على شروط العبادة والفروق بين الركن والشرط وتجنب الأسئلة التاريخية",
                  "e.g. Focus on key definitions and distinctions; avoid historical dates"
                )}
                className="admin-input"
              />
            </div>

            <div className="flex flex min-w-0-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveSourcesWithExam}
                  onChange={(e) => setSaveSourcesWithExam(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t(
                  "حفظ النص المفرغ والملفات المرفوعة مع الاختبار لإعادة الاستخدام لاحقًا",
                  "Save transcript & uploaded files with this exam for reuse"
                )}
              </label>

              {effectiveSaveMode === "append" && effectiveTargetExamId && (
                <button
                  type="button"
                  onClick={() => void saveSourceOnlyToExistingExam()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-semibold disabled:opacity-50"
                >
                  {savingSourceOnly ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  {savingSourceOnly
                    ? t("جارٍ حفظ المصدر...", "Saving source...")
                    : t("حفظ النص والملفات فقط", "Save source & files only")}
                </button>
              )}
            </div>
          </div>

          {/* 3. Generation settings */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-4">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-gray-800 dark:text-gray-200">
              <SlidersHorizontal size={14} className="text-emerald-600 dark:text-emerald-400" />
              {t("إعدادات التوليد", "Generation settings")}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid min-w-0-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t(`عدد الأسئلة: ${questionCount}`, `Questions: ${questionCount}`)}
                </label>
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    type="range"
                    min={1}
                    max={25}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                    disabled={busy}
                  />
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                    className="admin-input !w-16 text-center !px-1"
                    dir="ltr"
                    disabled={busy}
                  />
                </div>
                <div className="flex min-w-0 gap-1 mt-1.5">
                  {[5, 10, 15, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuestionCount(preset)}
                      disabled={busy}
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
                  disabled={busy}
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
                  disabled={busy || questionFormat === "true_false"}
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
                  disabled={busy}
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
                  disabled={busy}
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
                  disabled={busy}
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
                  disabled={busy}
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
              <div className="flex flex min-w-0-wrap gap-2">
                {STYLE_OPTIONS.map((style) => {
                  const active = questionStyles.includes(style.value);
                  return (
                    <button
                      key={style.value}
                      type="button"
                      onClick={() => toggleStyle(style.value)}
                      disabled={busy}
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
            <div className="grid sm:grid-cols-2 lg:grid min-w-0-cols-3 gap-2.5 text-xs text-gray-700 dark:text-gray-300 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={strictSourceOnly}
                  onChange={(e) => setStrictSourceOnly(e.target.checked)}
                  disabled={busy || sourceMode === "topic"}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("الالتزام الصارم بالمصدر فقط", "Strictly follow source text")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qualityReview}
                  onChange={(e) => setQualityReview(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("مراجعة لمنع تسريب الإجابة", "Auto-review answer leakage")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("خلط ترتيب الخيارات تلقائيًا", "Shuffle option order")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={avoidExisting}
                  onChange={(e) => setAvoidExisting(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("تجنّب تكرار أسئلة الاختبار الحالي", "Avoid existing exam questions")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExplanation}
                  onChange={(e) => setIncludeExplanation(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("إظهار تعليل الإجابة للمراجعة الإدارية", "Include admin explanation")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateEnglish}
                  onChange={(e) => setGenerateEnglish(e.target.checked)}
                  disabled={busy}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("توليد الترجمة الإنجليزية مباشرة", "Generate English directly")}
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={suggestTitle}
                  onChange={(e) => setSuggestTitle(e.target.checked)}
                  disabled={busy || effectiveSaveMode === "append"}
                  className="w-4 h-4 accent-emerald-600"
                />
                {t("اقتراح عنوان الاختبار تلقائيًا", "Suggest exam title automatically")}
              </label>
            </div>
          </div>

          {error && (
            <div className="flex min-w-0 items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3 py-2 text-xs text-red-700 dark:text-red-300 whitespace-pre-wrap">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex min-w-0-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runGenerate(false)}
              disabled={busy || !effectiveCourseId || (sourceMode === "subtitle" && subtitleKnownMissing)}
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
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-sm font-semibold transition-colors disabled:opacity-60"
              >
                <RefreshCw size={15} />
                {t("توليد دفعة إضافية", "Generate more")}
              </button>
            )}
          </div>

          {/* 4. Preview & inline editor */}
          {questions.length > 0 && (
            <div ref={previewRef} className="space-y-4 pt-2 border-t border-gray-200 dark:border-gray-800 scroll-mt-24">
              <div className="flex flex min-w-0-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/70 px-3.5 py-2.5">
                <div className="flex flex min-w-0-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700 dark:text-gray-200">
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
                  {missingAnswerCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-semibold">
                      <AlertTriangle size={11} />
                      {t(`${missingAnswerCount} بدون إجابة محددة`, `${missingAnswerCount} missing answer`)}
                    </span>
                  )}
                  {lastMeta && (
                    <span className="text-gray-500 dark:text-gray-400" dir="ltr">
                      {lastMeta.model}
                      {lastMeta.reviewed > 0 ? ` · ${lastMeta.reviewed} reviewed` : ""}
                    </span>
                  )}
                </div>

                <div className="flex flex min-w-0-wrap items-center gap-1.5 text-xs">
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
                    onClick={applyScoringToCurrentQuestions}
                    title={t("تطبيق وضع الدرجات والدرجة الأساسية على جميع الأسئلة", "Apply scoring settings to all questions")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    <SlidersHorizontal size={12} />
                    {t("تطبيق الدرجات", "Apply marks")}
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
                      setGeminiWarnings([]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <RotateCcw size={12} />
                    {t("مسح", "Reset")}
                  </button>
                </div>
              </div>

              {geminiWarnings.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-200">
                  {geminiWarnings.map((w, idx) => (
                    <div key={idx} className="flex min-w-0 items-start gap-1.5">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 max-h-[650px] overflow-y-auto pe-1">
                {questions.map((q, qIndex) => {
                  const isChecked = selectedIds.includes(q.id);
                  const diff = DIFF_META[q.difficulty];
                  const hasSingleCorrect = q.options.filter((o) => o.isCorrect).length === 1;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                        !hasSingleCorrect && isChecked
                          ? "border-amber-400 dark:border-amber-600 bg-amber-50/40 dark:bg-amber-950/20"
                          : isChecked
                            ? "border-emerald-300 dark:border-emerald-800 bg-white dark:bg-gray-900"
                            : "border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 opacity-70"
                      }`}
                    >
                      <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex min-w-0-wrap">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectQuestion(q.id)}
                            className="w-4 h-4 accent-emerald-600"
                          />
                          <span className="text-xs font-bold text-gray-900 dark:text-white">
                            {t(`سؤال ${qIndex + 1}`, `Q${qIndex + 1}`)}
                          </span>
                          <select
                            value={q.difficulty}
                            onChange={(e) => {
                              const nextDiff = e.target.value as "easy" | "medium" | "hard";
                              updateQuestion(
                                q.id,
                                pointsMode === "by_difficulty"
                                  ? { difficulty: nextDiff, points: pointsForDifficulty(nextDiff, pointsMode, defaultPoints) }
                                  : { difficulty: nextDiff }
                              );
                            }}
                            aria-label={t("مستوى الصعوبة", "Difficulty")}
                            className={`text-xs px-2 py-0.5 rounded-full border font-semibold cursor-pointer focus:outline-none ${diff.cls}`}
                          >
                            <option value="easy">{t("سهل", "Easy")}</option>
                            <option value="medium">{t("متوسط", "Medium")}</option>
                            <option value="hard">{t("صعب", "Hard")}</option>
                          </select>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                            {q.kind === "true_false" ? t("صح/خطأ", "T/F") : t("متعدد", "MCQ")}
                          </span>
                          {!hasSingleCorrect && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-semibold">
                              <AlertTriangle size={11} />
                              {t("حدّد الإجابة الصحيحة", "Pick correct answer")}
                            </span>
                          )}
                          {q.qualityWarning && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200">
                              <AlertTriangle size={11} />
                              {t("راجع الصياغة", "Check wording")}
                            </span>
                          )}
                        </div>

                        <div className="flex min-w-0 items-center gap-2">
                          <label className="inline-flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                            <span>{t("الدرجة", "Pts")}</span>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={q.points}
                              onChange={(e) =>
                                updateQuestion(q.id, { points: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })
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
                          <div key={opt.id} className="flex min-w-0 items-center gap-2">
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
                  <div className="grid sm:grid-cols-2 lg:grid min-w-0-cols-4 gap-3">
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
                    {(generateEnglish || titleEn.trim().length > 0) && (
                      <div className="sm:col-span-2 lg:col-span-4">
                        <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                          {t("عنوان الاختبار (بالإنجليزية - اختياري)", "Exam title (English - optional)")}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={titleEn}
                          onChange={(e) => setTitleEn(e.target.value)}
                          className="admin-input text-xs sm:text-sm"
                          disabled={saving}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex min-w-0-wrap items-center justify-between gap-3">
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
                    disabled={busy || selectedQuestions.length === 0}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    {saving
                      ? t("جارٍ رفع الملفات وحفظ الاختبار...", "Uploading & saving...")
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