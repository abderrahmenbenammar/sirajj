"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  extractAttendanceIdentity,
  extractDisplayCourseName,
} from "@/lib/attendance-session-key";

export type StudioOption = {
  id?: string;
  optionTextAr?: string;
  optionTextEn?: string;
  textAr?: string;
  isCorrect?: boolean;
  _count?: { selectedInAnswers?: number };
};

export type StudioQuestion = {
  id?: string;
  questionTextAr?: string;
  questionTextEn?: string;
  questionType?: string;
  points?: number;
  orderIndex?: number;
  explanationAr?: string;
  explanation?: string;
  options?: StudioOption[] | string[];
  correctIndex?: number;
  _count?: { answers?: number };
};

export type StudioExamData = {
  id: string;
  titleAr: string;
  titleEn?: string;
  passingScorePercentage: number;
  maxAttempts: number;
  attemptsCount?: number;
  completedAttemptsCount?: number;
  questions: StudioQuestion[];
};

type EditableOption = {
  clientKey: string;
  id?: string;
  optionTextAr: string;
  optionTextEn?: string;
  isCorrect: boolean;
  selectedCount: number;
};

type EditableQuestion = {
  clientKey: string;
  id?: string;
  questionTextAr: string;
  questionTextEn?: string;
  points: number;
  explanationAr?: string;
  answersCount: number;
  options: EditableOption[];
};

type Props = {
  courseId: string;
  sessionId?: string | null;
  transcriptText: string;
  sessionTitle?: string;
  initialExamId?: string | null;
  onTranscriptChange?: (val: string) => void;
  onSaveTranscript?: () => Promise<void> | void;
  defaultCourseName?: string;
  defaultCouncilNumber?: string;
  sessionsList?: Array<{ id: string; title: string }>;
  onExamCreated?: (examId: string, message: string) => void;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_QUESTIONS = 50;

let keySeq = 0;
function nextKey(prefix: string): string {
  keySeq += 1;
  return `${prefix}_${keySeq}`;
}

function asValidUuid(value?: string): string | undefined {
  return value && UUID_RE.test(value) ? value : undefined;
}

function buildAttendancePrefix(courseName: string, councilNumber: string): string {
  const cleanCourse = courseName.trim();
  const cleanCouncil = councilNumber.trim();
  const councilLabel = cleanCouncil
    ? cleanCouncil.startsWith("المجلس")
      ? cleanCouncil
      : `المجلس ${cleanCouncil}`
    : "";
  return [cleanCourse, councilLabel].filter(Boolean).join(" — ");
}

function composeExamTitle(baseTitle: string, courseName: string, councilNumber: string): string {
  const prefix = buildAttendancePrefix(courseName, councilNumber);
  const cleanBase = baseTitle.trim();
  if (!prefix) return cleanBase || "اختبار الحصة الحضورية";
  if (!cleanBase) return `اختبار: ${prefix}`;
  if (cleanBase.includes(prefix)) return cleanBase;
  return `${prefix} | ${cleanBase}`;
}

function toEditableQuestions(rawList: StudioQuestion[], fallbackPoints: number): EditableQuestion[] {
  return rawList.map((q) => {
    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const options: EditableOption[] = rawOpts.map((opt, idx) => {
      if (typeof opt === "string") {
        return {
          clientKey: nextKey("opt"),
          optionTextAr: opt,
          isCorrect: q.correctIndex === idx,
          selectedCount: 0,
        };
      }
      return {
        clientKey: nextKey("opt"),
        id: asValidUuid(opt.id),
        optionTextAr: opt.optionTextAr ?? opt.textAr ?? "",
        optionTextEn: opt.optionTextEn,
        isCorrect: Boolean(opt.isCorrect) || q.correctIndex === idx,
        selectedCount: opt._count?.selectedInAnswers ?? 0,
      };
    });

    if (options.length === 0) {
      options.push(
        { clientKey: nextKey("opt"), optionTextAr: "", isCorrect: true, selectedCount: 0 },
        { clientKey: nextKey("opt"), optionTextAr: "", isCorrect: false, selectedCount: 0 }
      );
    } else if (!options.some((o) => o.isCorrect)) {
      options[0].isCorrect = true;
    } else {
      // Ensure exactly one correct option is selected in the editor
      let foundFirst = false;
      for (const o of options) {
        if (o.isCorrect) {
          if (!foundFirst) foundFirst = true;
          else o.isCorrect = false;
        }
      }
    }

    return {
      clientKey: nextKey("q"),
      id: asValidUuid(q.id),
      questionTextAr: q.questionTextAr ?? "",
      questionTextEn: q.questionTextEn,
      points:
        typeof q.points === "number" && Number.isInteger(q.points) && q.points >= 1
          ? q.points
          : Math.max(1, fallbackPoints || 1),
      explanationAr: q.explanationAr ?? q.explanation,
      answersCount: q._count?.answers ?? 0,
      options,
    };
  });
}

function buildBlankQuestion(type: "mcq" | "true_false", points: number, optCount = 4): EditableQuestion {
  if (type === "true_false") {
    return {
      clientKey: nextKey("q"),
      questionTextAr: "",
      points: Math.max(1, points || 1),
      answersCount: 0,
      options: [
        { clientKey: nextKey("opt"), optionTextAr: "صواب", isCorrect: true, selectedCount: 0 },
        { clientKey: nextKey("opt"), optionTextAr: "خطأ", isCorrect: false, selectedCount: 0 },
      ],
    };
  }
  const safeCount = Math.min(Math.max(optCount, MIN_OPTIONS), MAX_OPTIONS);
  return {
    clientKey: nextKey("q"),
    questionTextAr: "",
    points: Math.max(1, points || 1),
    answersCount: 0,
    options: Array.from({ length: safeCount }, (_, i) => ({
      clientKey: nextKey("opt"),
      optionTextAr: "",
      isCorrect: i === 0,
      selectedCount: 0,
    })),
  };
}

function buildSnapshot(
  titleAr: string,
  passingScore: number,
  maxAttempts: number,
  questions: EditableQuestion[]
): string {
  return JSON.stringify({
    titleAr: titleAr.trim(),
    passingScore,
    maxAttempts,
    questions: questions.map((q) => ({
      id: q.id ?? "",
      questionTextAr: q.questionTextAr.trim(),
      points: q.points,
      options: q.options.map((o) => ({
        id: o.id ?? "",
        optionTextAr: o.optionTextAr.trim(),
        isCorrect: o.isCorrect,
      })),
    })),
  });
}

function validateEditorState(
  titleAr: string,
  passingScore: number,
  maxAttempts: number,
  questions: EditableQuestion[]
): string | null {
  if (!titleAr.trim()) {
    return "عنوان الاختبار مطلوب.";
  }
  if (!Number.isInteger(passingScore) || passingScore < 0 || passingScore > 100) {
    return "نسبة النجاح يجب أن تكون عددًا صحيحًا بين 0 و 100.";
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 50) {
    return "الحد الأقصى للمحاولات يجب أن يكون عددًا صحيحًا بين 1 و 50.";
  }
  if (questions.length === 0) {
    return "يجب إضافة سؤال واحد على الأقل قبل الحفظ.";
  }
  if (questions.length > MAX_QUESTIONS) {
    return `الحد الأقصى لعدد الأسئلة هو ${MAX_QUESTIONS} سؤالًا.`;
  }

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const num = i + 1;
    if (!q.questionTextAr.trim()) {
      return `نص السؤال ${num} فارغ.`;
    }
    if (!Number.isInteger(q.points) || q.points < 1 || q.points > 100) {
      return `درجة السؤال ${num} يجب أن تكون بين 1 و 100.`;
    }
    if (q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS) {
      return `السؤال ${num} يجب أن يحتوي على ${MIN_OPTIONS} إلى ${MAX_OPTIONS} خيارات.`;
    }
    let correctCount = 0;
    for (let oi = 0; oi < q.options.length; oi += 1) {
      if (!q.options[oi].optionTextAr.trim()) {
        return `نص الخيار ${oi + 1} في السؤال ${num} فارغ.`;
      }
      if (q.options[oi].isCorrect) correctCount += 1;
    }
    if (correctCount !== 1) {
      return `حدد إجابة صحيحة واحدة فقط للسؤال ${num}.`;
    }
  }
  return null;
}

function normalizeExamPayload(raw: unknown, fallbackId: string, fallbackTitle: string): StudioExamData {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const examObj = obj.exam && typeof obj.exam === "object" ? (obj.exam as Record<string, unknown>) : obj;
  const list =
    (Array.isArray(examObj.questions) ? examObj.questions : null) ??
    (Array.isArray(obj.questions) ? obj.questions : null) ??
    (Array.isArray(examObj.quizzes) ? examObj.quizzes : null) ??
    [];

  return {
    id: typeof examObj.id === "string" && examObj.id ? examObj.id : fallbackId,
    titleAr:
      typeof examObj.titleAr === "string" && examObj.titleAr.trim()
        ? examObj.titleAr
        : typeof obj.suggestedTitleAr === "string" && obj.suggestedTitleAr.trim()
          ? obj.suggestedTitleAr
          : fallbackTitle,
    titleEn: typeof examObj.titleEn === "string" ? examObj.titleEn : undefined,
    passingScorePercentage:
      typeof examObj.passingScorePercentage === "number" ? examObj.passingScorePercentage : 60,
    maxAttempts: typeof examObj.maxAttempts === "number" ? examObj.maxAttempts : 1,
    attemptsCount:
      typeof examObj.attemptsCount === "number" ? examObj.attemptsCount : 0,
    completedAttemptsCount:
      typeof examObj.completedAttemptsCount === "number" ? examObj.completedAttemptsCount : 0,
    questions: list as StudioQuestion[],
  };
}

export default function AttendanceExamStudio({
  courseId,
  sessionId,
  transcriptText,
  sessionTitle,
  initialExamId,
  defaultCourseName,
  defaultCouncilNumber,
  sessionsList,
  onTranscriptChange,
  onSaveTranscript,
  onExamCreated,
}: Props) {
  const [studioOpen, setStudioOpen] = useState(true);
  const [questionCount, setQuestionCount] = useState(8);
  const [questionFormat, setQuestionFormat] = useState<"mixed" | "mcq" | "true_false">("mixed");
  const [optionsCount, setOptionsCount] = useState(4);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [diacriticsMode, setDiacriticsMode] = useState<"none" | "light" | "full">("full");
  const [defaultPoints, setDefaultPoints] = useState(1);
  const [focusInstructions, setFocusInstructions] = useState("");
  const [metaOverrides, setMetaOverrides] = useState<
    Record<string, { course?: string; council?: string }>
  >({});
  const metaScope = sessionId ?? "__new__";

  const courseGroups = useMemo(() => {
    const map = new Map<
      string,
      { courseKey: string; label: string; councils: string[] }
    >();
    for (const s of sessionsList ?? []) {
      const { courseKey, councilNumber } = extractAttendanceIdentity(s.title);
      if (!courseKey) continue;
      let group = map.get(courseKey);
      if (!group) {
        const label = extractDisplayCourseName(s.title) || courseKey;
        group = { courseKey, label, councils: [] };
        map.set(courseKey, group);
      }
      if (councilNumber && !group.councils.includes(councilNumber)) {
        group.councils.push(councilNumber);
      }
    }
    for (const group of map.values()) {
      group.councils.sort((a, b) => {
        const na = Number.parseInt(a, 10);
        const nb = Number.parseInt(b, 10);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
          return na - nb;
        }
        return a.localeCompare(b, "ar");
      });
    }
    return Array.from(map.values());
  }, [sessionsList]);

  const parsedIdentity = sessionTitle
    ? extractAttendanceIdentity(sessionTitle)
    : { courseKey: "", councilNumber: "" };
  const defaultCourseKey = defaultCourseName
    ? extractAttendanceIdentity(defaultCourseName).courseKey
    : "";
  const currentOverride = metaOverrides[metaScope];

  const matchedSessionGroup = parsedIdentity.courseKey
    ? courseGroups.find((g) => g.courseKey === parsedIdentity.courseKey)
    : undefined;
  const matchedDefaultGroup = defaultCourseKey
    ? courseGroups.find((g) => g.courseKey === defaultCourseKey)
    : undefined;

  const selectedCourseKey =
    currentOverride?.course !== undefined
      ? currentOverride.course
      : sessionId
        ? (matchedSessionGroup?.courseKey ?? "")
        : (matchedDefaultGroup?.courseKey ?? "");

  const selectedGroup = selectedCourseKey
    ? courseGroups.find((g) => g.courseKey === selectedCourseKey)
    : undefined;
  const availableCouncils = selectedGroup?.councils ?? [];

  const candidateCouncil =
    currentOverride?.council !== undefined
      ? currentOverride.council
      : sessionId
        ? parsedIdentity.councilNumber
        : defaultCouncilNumber && availableCouncils.includes(defaultCouncilNumber)
          ? defaultCouncilNumber
          : availableCouncils.length === 1
            ? availableCouncils[0]
            : "";

  const effectiveCourseName = selectedGroup
    ? selectedGroup.label
    : sessionId && sessionTitle && currentOverride?.course === undefined
      ? extractDisplayCourseName(sessionTitle)
      : "";

  const effectiveCouncilNumber = selectedGroup
    ? availableCouncils.includes(candidateCouncil)
      ? candidateCouncil
      : ""
    : sessionId && currentOverride?.course === undefined
      ? parsedIdentity.councilNumber
      : "";

  const attendancePrefix = buildAttendancePrefix(
    effectiveCourseName,
    effectiveCouncilNumber
  );

  // Published exam ID (null while creating/editing a pre-publish draft)
  const [examId, setExamId] = useState<string | null>(initialExamId ?? null);
  const [draftActive, setDraftActive] = useState(false);
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [editTitle, setEditTitle] = useState("");
  const [editPassingScore, setEditPassingScore] = useState(60);
  const [editMaxAttempts, setEditMaxAttempts] = useState(1);
  const [attemptsCount, setAttemptsCount] = useState(0);
  const [completedAttemptsCount, setCompletedAttemptsCount] = useState(0);
  const [regradeExistingAttempts, setRegradeExistingAttempts] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");

  const [generating, setGenerating] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [savePopup, setSavePopup] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const lastSessionIdRef = useRef<string | null | undefined>(sessionId);
  const lastInitialExamIdRef = useRef<string | null | undefined>(initialExamId);

  const applyServerExam = useCallback(
    (normalized: StudioExamData) => {
      const editable = toEditableQuestions(normalized.questions, defaultPoints);
      setExamId(normalized.id);
      setDraftActive(false);
      setEditTitle(normalized.titleAr);
      setEditPassingScore(normalized.passingScorePercentage);
      setEditMaxAttempts(normalized.maxAttempts);
      setAttemptsCount(normalized.attemptsCount ?? 0);
      setCompletedAttemptsCount(normalized.completedAttemptsCount ?? 0);
      setQuestions(editable);
      setSavedSnapshot(
        buildSnapshot(
          normalized.titleAr,
          normalized.passingScorePercentage,
          normalized.maxAttempts,
          editable
        )
      );
      setRegradeExistingAttempts(false);
    },
    [defaultPoints]
  );

  const fetchExamById = useCallback(
    async (targetId: string, fallbackTitle?: string) => {
      if (!targetId) return;
      setLoadingExam(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/admin/exams/" + encodeURIComponent(targetId), {
          cache: "no-store",
        });
        if (!res.ok) {
          setErrorBanner("تعذر تحميل بيانات الاختبار من الخادم.");
          return;
        }
        const raw = await res.json();
        const normalized = normalizeExamPayload(
          raw,
          targetId,
          fallbackTitle || sessionTitle || "اختبار الحصة الحضورية"
        );
        applyServerExam(normalized);
      } catch {
        setErrorBanner("تعذر الاتصال بالخادم أثناء تحميل الاختبار.");
      } finally {
        setLoadingExam(false);
      }
    },
    [applyServerExam, sessionTitle]
  );

  useEffect(() => {
    const sessionChanged = lastSessionIdRef.current !== sessionId;
    const initialChanged = lastInitialExamIdRef.current !== initialExamId;
    lastSessionIdRef.current = sessionId;
    lastInitialExamIdRef.current = initialExamId;

    if (!sessionChanged && !initialChanged) return;

    const timer = window.setTimeout(() => {
      if (initialExamId && initialExamId !== examId) {
        setExamId(initialExamId);
        void fetchExamById(initialExamId);
      } else if (!initialExamId && sessionChanged) {
        setExamId(null);
        setDraftActive(false);
        setQuestions([]);
        setEditTitle("");
        setAttemptsCount(0);
        setCompletedAttemptsCount(0);
        setSavedSnapshot("");
        setRegradeExistingAttempts(false);
        setStatusBanner(null);
        setErrorBanner(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionId, initialExamId, examId, fetchExamById]);

  // Initial load on mount if initialExamId is already provided
  const mountedRef = useRef(false);
  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    if (!initialExamId) return;
    const timer = window.setTimeout(() => {
      void fetchExamById(initialExamId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialExamId, fetchExamById]);

  const currentSnapshot = useMemo(
    () => buildSnapshot(editTitle, editPassingScore, editMaxAttempts, questions),
    [editTitle, editPassingScore, editMaxAttempts, questions]
  );
  const isDirty = Boolean(examId) && savedSnapshot !== "" && currentSnapshot !== savedSnapshot;
  const showEditor = Boolean(examId) || draftActive;

  function showPopup(type: "success" | "error", text: string) {
    setSavePopup({ type, text });
    if (type === "success") {
      window.setTimeout(() => setSavePopup(null), 3500);
    }
  }

  async function handleGenerateDraft() {
    setErrorBanner(null);
    setStatusBanner(null);

    if (!courseId) {
      setErrorBanner("اختر الدورة المرتبطة بالمجلس أولًا.");
      return;
    }
    const cleanSource = transcriptText.trim();
    if (cleanSource.length < 30) {
      setErrorBanner("أدخل تفريغ الحصة الحضورية (30 حرفًا على الأقل) قبل التوليد.");
      return;
    }
    if (draftActive && questions.length > 0) {
      const ok = window.confirm("سيؤدي إعادة التوليد إلى استبدال أسئلة المسودة الحالية. هل تريد المتابعة؟");
      if (!ok) return;
    }

    setGenerating(true);
    try {
      const titleDefault = attendancePrefix
        ? `اختبار: ${attendancePrefix}`
        : sessionTitle?.trim()
          ? `اختبار: ${sessionTitle.trim()}`
          : "اختبار الحصة الحضورية";

      const aiRes = await fetch("/api/admin/exams/generate-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          sourceMode: "text",
          sourceText: cleanSource,
          questionCount,
          questionFormat,
          optionsCount,
          difficulty,
          diacriticsMode,
          defaultPoints,
          focusInstructions: focusInstructions.trim() || undefined,
          suggestTitle: true,
        }),
      });
      const aiJson = (await aiRes.json().catch(() => ({}))) as {
        error?: string;
        suggestedTitleAr?: string;
        questions?: StudioQuestion[];
      };
      if (!aiRes.ok) {
        setErrorBanner(aiJson.error ?? "تعذر توليد الأسئلة بالذكاء الاصطناعي.");
        return;
      }

      const generated = Array.isArray(aiJson.questions) ? aiJson.questions : [];
      if (generated.length === 0) {
        setErrorBanner("لم تُرجع خدمة التوليد أسئلة. جرّب تعديل النص أو الإعدادات.");
        return;
      }

      const finalTitle = aiJson.suggestedTitleAr?.trim()
        ? composeExamTitle(aiJson.suggestedTitleAr, effectiveCourseName, effectiveCouncilNumber)
        : titleDefault;

      setEditTitle(finalTitle);
      setQuestions(toEditableQuestions(generated, defaultPoints));
      setDraftActive(true);
      setStatusBanner("تم توليد المسودة بنجاح — يمكنك تعديل الأسئلة والإعدادات الآن قبل النشر.");
    } catch {
      setErrorBanner("تعذر الاتصال بخدمة التوليد الذكي.");
    } finally {
      setGenerating(false);
    }
  }

  function handleStartManualDraft() {
    setErrorBanner(null);
    setStatusBanner(null);
    const titleDefault = attendancePrefix
      ? `اختبار: ${attendancePrefix}`
      : sessionTitle?.trim()
        ? `اختبار: ${sessionTitle.trim()}`
        : "اختبار الحصة الحضورية";
    setEditTitle(titleDefault);
    setEditPassingScore(60);
    setEditMaxAttempts(1);
    setQuestions([buildBlankQuestion("mcq", defaultPoints, optionsCount)]);
    setDraftActive(true);
    setStatusBanner("تم فتح مسودة فارغة — أضف الأسئلة وعدّلها ثم اضغط «نشر وحفظ الاختبار».");
  }

  function handleDiscardDraft() {
    if (questions.length > 0) {
      const ok = window.confirm("هل تريد إلغاء المسودة غير المنشورة؟");
      if (!ok) return;
    }
    setDraftActive(false);
    setQuestions([]);
    setStatusBanner(null);
    setErrorBanner(null);
  }

  async function handlePublishDraft() {
    setErrorBanner(null);
    setStatusBanner(null);

    if (!courseId) {
      setErrorBanner("اختر الدورة المرتبطة بالمجلس أولًا.");
      return;
    }
    const validationErr = validateEditorState(editTitle, editPassingScore, editMaxAttempts, questions);
    if (validationErr) {
      setErrorBanner(validationErr);
      showPopup("error", validationErr);
      return;
    }

    setSaving(true);
    let createdId: string | null = null;
    try {
      const createRes = await fetch("/api/admin/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          titleAr: editTitle.trim(),
          passingScorePercentage: editPassingScore,
          maxAttempts: editMaxAttempts,
          isAttendanceExam: true,
          attendanceSessionId: sessionId ?? undefined,
        }),
      });
      const createJson = (await createRes.json().catch(() => ({}))) as {
        id?: string;
        examId?: string;
        error?: string;
      };
      if (!createRes.ok) {
        throw new Error(createJson.error ?? "تعذر إنشاء سجل الاختبار.");
      }
      createdId = createJson.id ?? createJson.examId ?? null;
      if (!createdId) {
        throw new Error("لم يتم استلام معرف الاختبار الجديد.");
      }

      const bulkRes = await fetch(
        "/api/admin/exams/" + encodeURIComponent(createdId) + "/questions/bulk",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questions: questions.map((q) => ({
              questionTextAr: q.questionTextAr.trim(),
              questionTextEn: q.questionTextEn ?? null,
              points: q.points,
              options: q.options.map((o) => ({
                optionTextAr: o.optionTextAr.trim(),
                optionTextEn: o.optionTextEn ?? null,
                isCorrect: o.isCorrect,
              })),
            })),
          }),
        }
      );
      const bulkJson = (await bulkRes.json().catch(() => ({}))) as { error?: string };
      if (!bulkRes.ok) {
        // Roll back the empty newly-created exam so the user can retry cleanly from their draft.
        await fetch("/api/admin/exams/" + encodeURIComponent(createdId), { method: "DELETE" }).catch(
          () => null
        );
        createdId = null;
        throw new Error(bulkJson.error ?? "تعذر حفظ أسئلة الاختبار.");
      }

      if (sessionId) {
        const linkRes = await fetch(
          "/api/admin/attendance/sessions/" + encodeURIComponent(sessionId),
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "link_exam", standaloneExamId: createdId }),
          }
        );
        if (!linkRes.ok) {
          console.warn("[AttendanceExamStudio] Failed to link exam to session", linkRes.status);
        }
      }

      const hasFallback = bulkRes.headers.get("X-Siraj-Translation-Fallback") === "true";
      const okMsg = hasFallback
        ? "تم نشر الاختبار وحفظه (تعذّر ترجمة بعض النصوص الإنجليزية مؤقتًا)."
        : "تم نشر الاختبار وحفظه بنجاح — ويمكنك تعديله في أي وقت.";

      setExamId(createdId);
      setDraftActive(false);
      setStatusBanner(okMsg);
      showPopup("success", okMsg);
      onExamCreated?.(createdId, "تم نشر الاختبار وحفظه بنجاح");
      await fetchExamById(createdId, editTitle.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "تعذر نشر الاختبار.";
      setErrorBanner(msg);
      showPopup("error", msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePublishedEdits() {
    if (!examId) return;
    setErrorBanner(null);
    setStatusBanner(null);

    const validationErr = validateEditorState(editTitle, editPassingScore, editMaxAttempts, questions);
    if (validationErr) {
      setErrorBanner(validationErr);
      showPopup("error", validationErr);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(
        "/api/admin/exams/" + encodeURIComponent(examId) + "/questions",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            titleAr: editTitle.trim(),
            passingScorePercentage: editPassingScore,
            maxAttempts: editMaxAttempts,
            regradeExistingAttempts: completedAttemptsCount > 0 ? regradeExistingAttempts : false,
            questions: questions.map((q) => ({
              id: asValidUuid(q.id),
              questionTextAr: q.questionTextAr.trim(),
              questionTextEn: q.questionTextEn ?? null,
              points: q.points,
              options: q.options.map((o) => ({
                id: asValidUuid(o.id),
                optionTextAr: o.optionTextAr.trim(),
                optionTextEn: o.optionTextEn ?? null,
                isCorrect: o.isCorrect,
              })),
            })),
          }),
        }
      );

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        exam?: unknown;
        regradedAttemptsCount?: number;
      };
      if (!res.ok) {
        const msg = json.error ?? "تعذر حفظ التعديلات على الاختبار.";
        setErrorBanner(msg);
        showPopup("error", msg);
        return;
      }

      if (json.exam) {
        const normalized = normalizeExamPayload(
          json.exam,
          examId,
          editTitle.trim() || sessionTitle || "اختبار الحصة الحضورية"
        );
        applyServerExam(normalized);
      } else {
        await fetchExamById(examId, editTitle.trim());
      }

      const fallback = res.headers.get("X-Siraj-Translation-Fallback") === "true";
      const regraded = Number(json.regradedAttemptsCount ?? 0);
      let msg = "تم حفظ التعديلات على الاختبار بنجاح.";
      if (regradeExistingAttempts && completedAttemptsCount > 0) {
        msg =
          regraded > 0
            ? `تم حفظ التعديلات وإعادة احتساب ${regraded} محاولة مكتملة.`
            : "تم حفظ التعديلات (لم تتغير أي درجة بعد إعادة الاحتساب).";
      }
      if (fallback) {
        msg += " (حُفظ النص العربي وتعذّر تحديث بعض الترجمات الإنجليزية مؤقتًا).";
      }

      setStatusBanner(msg);
      showPopup("success", msg);
    } catch {
      const msg = "تعذر الاتصال بالخادم أثناء حفظ التعديلات.";
      setErrorBanner(msg);
      showPopup("error", msg);
    } finally {
      setSaving(false);
    }
  }

  function updateQuestion(qKey: string, updater: (q: EditableQuestion) => EditableQuestion) {
    setQuestions((prev) => prev.map((q) => (q.clientKey === qKey ? updater(q) : q)));
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    setQuestions((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function duplicateQuestion(index: number) {
    setQuestions((prev) => {
      if (prev.length >= MAX_QUESTIONS) return prev;
      const src = prev[index];
      const clone: EditableQuestion = {
        clientKey: nextKey("q"),
        questionTextAr: src.questionTextAr,
        questionTextEn: src.questionTextEn,
        points: src.points,
        answersCount: 0,
        options: src.options.map((o) => ({
          clientKey: nextKey("opt"),
          optionTextAr: o.optionTextAr,
          optionTextEn: o.optionTextEn,
          isCorrect: o.isCorrect,
          selectedCount: 0,
        })),
      };
      const copy = [...prev];
      copy.splice(index + 1, 0, clone);
      return copy;
    });
  }

  function deleteQuestion(index: number) {
    setQuestions((prev) => {
      const q = prev[index];
      if (!q || q.answersCount > 0) return prev;
      return prev.filter((_, i) => i !== index);
    });
  }

  function addQuestion(type: "mcq" | "true_false") {
    setQuestions((prev) => {
      if (prev.length >= MAX_QUESTIONS) return prev;
      return [...prev, buildBlankQuestion(type, defaultPoints, optionsCount)];
    });
  }

  function addOption(qKey: string) {
    updateQuestion(qKey, (q) => {
      if (q.options.length >= MAX_OPTIONS) return q;
      return {
        ...q,
        options: [
          ...q.options,
          { clientKey: nextKey("opt"), optionTextAr: "", isCorrect: false, selectedCount: 0 },
        ],
      };
    });
  }

  function deleteOption(qKey: string, optKey: string) {
    updateQuestion(qKey, (q) => {
      if (q.options.length <= MIN_OPTIONS) return q;
      const target = q.options.find((o) => o.clientKey === optKey);
      if (!target || target.selectedCount > 0) return q;
      const remaining = q.options.filter((o) => o.clientKey !== optKey);
      if (!remaining.some((o) => o.isCorrect) && remaining.length > 0) {
        remaining[0] = { ...remaining[0], isCorrect: true };
      }
      return { ...q, options: remaining };
    });
  }

  function setCorrectOption(qKey: string, optKey: string) {
    updateQuestion(qKey, (q) => ({
      ...q,
      options: q.options.map((o) => ({ ...o, isCorrect: o.clientKey === optKey })),
    }));
  }

  function handleReloadFromServer() {
    if (!examId) return;
    if (isDirty) {
      const ok = window.confirm("ستُفقد التعديلات غير المحفوظة. هل تريد إعادة التحميل من الخادم؟");
      if (!ok) return;
    }
    void fetchExamById(examId, editTitle || sessionTitle);
  }

  const totalPoints = useMemo(
    () => questions.reduce((sum, q) => sum + (Number.isInteger(q.points) && q.points > 0 ? q.points : 0), 0),
    [questions]
  );

  return (
    <div dir="rtl" className="space-y-5">
      {/* بطاقة إعدادات وتوليد الاختبار المضمّنة */}
      <div className="rounded-2xl border border-emerald-500/30 bg-[#0b1116] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <div className="text-sm font-bold text-emerald-300">
              قائمة توليد وتعديل اختبارات الدروس الحضورية
            </div>
            <div className="text-xs text-slate-400">
              {examId
                ? "هذه الجلسة مرتبطة باختبار منشور — يمكنك تعديله بالأسفل مباشرةً في أي وقت."
                : "ولّد مسودة بالذكاء الاصطناعي وعدّل الأسئلة والإعدادات قبل النشر، أو أنشئ اختبارًا يدويًا."}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!examId ? (
              <>
                <button
                  type="button"
                  disabled={generating || saving}
                  onClick={() => void handleGenerateDraft()}
                  className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {generating
                    ? "جاري توليد المسودة..."
                    : draftActive
                      ? "إعادة توليد المسودة"
                      : "توليد مسودة للمراجعة والتعديل"}
                </button>
                {!draftActive ? (
                  <button
                    type="button"
                    disabled={generating || saving}
                    onClick={handleStartManualDraft}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60"
                  >
                    + مسودة يدوية
                  </button>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setStudioOpen((prev) => !prev)}
              className="rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-2 text-xs text-slate-200 hover:border-slate-500"
            >
              {studioOpen ? "إخفاء الإعدادات" : "إظهار الإعدادات"}
            </button>
          </div>
        </div>

        {studioOpen ? (
          <div className="p-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300">
                <span>اسم الدورة الحضورية</span>
                <select
                  value={selectedCourseKey}
                  disabled={courseGroups.length === 0}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    const nextGroup = courseGroups.find((g) => g.courseKey === nextKey);
                    const nextCouncil =
                      nextGroup && nextGroup.councils.length === 1
                        ? nextGroup.councils[0]
                        : "";
                    setMetaOverrides((prev) => ({
                      ...prev,
                      [metaScope]: { course: nextKey, council: nextCouncil },
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark] disabled:opacity-60"
                >
                  <option value="">
                    {courseGroups.length === 0
                      ? "لا توجد مجالس منشأة بعد"
                      : "اختر الدورة الحضورية..."}
                  </option>
                  {courseGroups.map((group) => (
                    <option key={group.courseKey} value={group.courseKey}>
                      {group.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>رقم المجلس</span>
                <select
                  value={effectiveCouncilNumber}
                  disabled={!selectedCourseKey || availableCouncils.length === 0}
                  onChange={(e) =>
                    setMetaOverrides((prev) => ({
                      ...prev,
                      [metaScope]: { course: selectedCourseKey, council: e.target.value },
                    }))
                  }
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark] tabular-nums disabled:opacity-60"
                >
                  <option value="">
                    {!selectedCourseKey
                      ? "اختر الدورة أولًا..."
                      : availableCouncils.length === 0
                        ? "لا توجد مجالس مرقّمة"
                        : "اختر رقم المجلس..."}
                  </option>
                  {availableCouncils.map((num) => (
                    <option key={num} value={num}>
                      المجلس {num}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {attendancePrefix ? (
              <p className="text-[11px] text-emerald-300/90">
                سيُضاف تلقائيًا إلى عنوان الاختبار عند التوليد:{" "}
                <span className="font-semibold text-emerald-200">{attendancePrefix}</span>
              </p>
            ) : null}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">تفريغ الحصة الحضورية</span>
                {onSaveTranscript ? (
                  <button
                    type="button"
                    disabled={savingTranscript}
                    onClick={async () => {
                      setSavingTranscript(true);
                      try {
                        await onSaveTranscript();
                      } finally {
                        setSavingTranscript(false);
                      }
                    }}
                    className="rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-400 disabled:opacity-60"
                  >
                    {savingTranscript ? "جاري الحفظ..." : "حفظ التفريغ"}
                  </button>
                ) : null}
              </div>
              <textarea
                rows={5}
                value={transcriptText}
                onChange={(e) => onTranscriptChange?.(e.target.value)}
                placeholder="الصق هنا تفريغ درس الحصة الحضورية أو ملخصه العلمي لتوليد أسئلة اختبار مستقلة..."
                className="w-full rounded-xl border border-slate-700 bg-[#111922] p-3.5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </div>

            {!examId ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>عدد الأسئلة</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value) || 8))}
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </label>

                  <label className="space-y-1 text-xs text-slate-300">
                    <span>صيغة الأسئلة</span>
                    <select
                      value={questionFormat}
                      onChange={(e) =>
                        setQuestionFormat(e.target.value as "mcq" | "mixed" | "true_false")
                      }
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    >
                      <option value="mixed">متنوع (اختيار + صواب/خطأ)</option>
                      <option value="mcq">اختيار من متعدد فقط</option>
                      <option value="true_false">صواب وخطأ فقط</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs text-slate-300">
                    <span>عدد الخيارات</span>
                    <select
                      value={optionsCount}
                      onChange={(e) => setOptionsCount(Number(e.target.value) || 4)}
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    >
                      <option value={3}>3 خيارات</option>
                      <option value={4}>4 خيارات (الافتراضي)</option>
                      <option value={5}>5 خيارات</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs text-slate-300">
                    <span>مستوى الصعوبة</span>
                    <select
                      value={difficulty}
                      onChange={(e) =>
                        setDifficulty(e.target.value as "easy" | "medium" | "hard")
                      }
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    >
                      <option value="easy">سهل</option>
                      <option value="medium">متوسط</option>
                      <option value="hard">متقدم</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs text-slate-300">
                    <span>الضبط بالشكل</span>
                    <select
                      value={diacriticsMode}
                      onChange={(e) =>
                        setDiacriticsMode(e.target.value as "none" | "light" | "full")
                      }
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    >
                      <option value="full">ضبط كامل</option>
                      <option value="light">ضبط خفيف عند اللبس</option>
                      <option value="none">بدون تشكيل</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs text-slate-300">
                    <span>درجة السؤال</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={defaultPoints}
                      onChange={(e) => setDefaultPoints(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>اختصارات العدد:</span>
                    {[5, 10, 15, 20].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQuestionCount(n)}
                        className={`rounded-lg border px-2.5 py-1 ${
                          questionCount === n
                            ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                            : "border-slate-700 bg-[#111922] text-slate-300 hover:border-slate-500"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={focusInstructions}
                    onChange={(e) => setFocusInstructions(e.target.value)}
                    placeholder="تعليمات تركيز إضافية (اختياري)..."
                    className="min-w-[240px] flex-1 rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {statusBanner ? (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-200">
          {statusBanner}
        </div>
      ) : null}

      {errorBanner ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {errorBanner}
        </div>
      ) : null}

      {/* محرّر الاختبار الكامل (يعمل قبل النشر كمسودة وبعد النشر كاختبار حيّ) */}
      {showEditor ? (
        <section className="rounded-2xl border border-emerald-500/30 bg-[#111922] p-5 sm:p-6 space-y-5">
          {/* الشريط العلوي */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {examId ? (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-0.5 text-xs font-bold text-emerald-300">
                    اختبار منشور — قابل للتعديل
                  </span>
                ) : (
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-0.5 text-xs font-bold text-amber-200">
                    مسودة غير منشورة
                  </span>
                )}
                {isDirty ? (
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                    تعديلات غير محفوظة
                  </span>
                ) : null}
              </div>
              <h3 className="text-lg font-bold text-white">
                {editTitle.trim() || "اختبار الحصة الحضورية"}
              </h3>
              <p className="text-xs text-slate-400">
                عدد الأسئلة: <span className="text-slate-200 font-semibold">{questions.length}</span>
                {" — "}
                مجموع الدرجات: <span className="text-slate-200 font-semibold">{totalPoints}</span>
                {examId && attemptsCount > 0 ? (
                  <>
                    {" — "}
                    محاولات الطلاب:{" "}
                    <span className="text-amber-300 font-semibold">
                      {attemptsCount} ({completedAttemptsCount} مكتملة)
                    </span>
                  </>
                ) : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {examId ? (
                <button
                  type="button"
                  disabled={loadingExam || saving}
                  onClick={handleReloadFromServer}
                  className="rounded-xl border border-slate-700 bg-[#0b1116] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400 disabled:opacity-60"
                >
                  {loadingExam ? "جاري التحديث..." : isDirty ? "تراجع وإعادة التحميل" : "تحديث من الخادم"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || generating}
                  onClick={handleDiscardDraft}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-60"
                >
                  إلغاء المسودة
                </button>
              )}
            </div>
          </div>

          {/* تحذير وجود محاولات سابقة بعد النشر */}
          {examId && attemptsCount > 0 ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-100">
              توجد <strong>{attemptsCount}</strong> محاولة طلابية مسجّلة على هذا الاختبار (منها{" "}
              <strong>{completedAttemptsCount}</strong> مكتملة). يمكنك تعديل نص السؤال أو الخيارات أو
              الإجابة الصحيحة أو الدرجات بحرية؛ لكن لا يُسمح بحذف الأسئلة أو الخيارات المرتبطة بإجابات
              سابقة حفاظًا على سجل الطلاب.
            </div>
          ) : null}

          {/* إعدادات الاختبار الأساسية */}
          <div className="rounded-2xl border border-slate-800 bg-[#0b1116] p-4 space-y-3">
            <div className="text-xs font-bold text-emerald-300">إعدادات الاختبار</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-slate-300">
                <span>عنوان الاختبار</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>نسبة النجاح (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editPassingScore}
                  onChange={(e) => {
                    const v = e.target.value === "" ? 0 : Number(e.target.value);
                    setEditPassingScore(Number.isFinite(v) ? v : 0);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>الحد الأقصى للمحاولات</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={editMaxAttempts}
                  onChange={(e) => {
                    const v = e.target.value === "" ? 1 : Number(e.target.value);
                    setEditMaxAttempts(Number.isFinite(v) ? v : 1);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
            </div>
          </div>

          {loadingExam && questions.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">جاري تحميل الأسئلة...</p>
          ) : (
            <div className="space-y-4">
              {questions.map((q, idx) => {
                const lockedQ = q.answersCount > 0;
                return (
                  <div
                    key={q.clientKey}
                    className="rounded-2xl border border-emerald-500/25 bg-[#0b1116] p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-emerald-300">السؤال {idx + 1}</span>
                        {lockedQ ? (
                          <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                            مرتبط بـ {q.answersCount} إجابة
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111922] px-2.5 py-1 text-xs text-slate-200">
                          <span>الدرجة</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={q.points}
                            onChange={(e) => {
                              const val = e.target.value === "" ? 1 : Number(e.target.value);
                              updateQuestion(q.clientKey, (curr) => ({
                                ...curr,
                                points: Number.isFinite(val) ? val : 1,
                              }));
                            }}
                            className="w-14 rounded bg-[#0b1116] px-1.5 py-0.5 text-center text-xs text-white outline-none focus:ring-1 focus:ring-emerald-400"
                          />
                        </label>
                        <button
                          type="button"
                          title="تحريك للأعلى"
                          disabled={idx === 0}
                          onClick={() => moveQuestion(idx, -1)}
                          className="rounded-lg border border-slate-700 bg-[#111922] px-2 py-1 text-xs text-slate-200 hover:border-slate-500 disabled:opacity-40"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          title="تحريك للأسفل"
                          disabled={idx === questions.length - 1}
                          onClick={() => moveQuestion(idx, 1)}
                          className="rounded-lg border border-slate-700 bg-[#111922] px-2 py-1 text-xs text-slate-200 hover:border-slate-500 disabled:opacity-40"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          title="تكرار السؤال"
                          disabled={questions.length >= MAX_QUESTIONS}
                          onClick={() => duplicateQuestion(idx)}
                          className="rounded-lg border border-slate-700 bg-[#111922] px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/60 disabled:opacity-40"
                        >
                          تكرار
                        </button>
                        <button
                          type="button"
                          title={
                            lockedQ
                              ? "لا يمكن حذف هذا السؤال لوجود إجابات طلاب مسجّلة عليه"
                              : "حذف السؤال"
                          }
                          disabled={lockedQ}
                          onClick={() => deleteQuestion(idx)}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          حذف
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={q.questionTextAr}
                      onChange={(e) =>
                        updateQuestion(q.clientKey, (curr) => ({
                          ...curr,
                          questionTextAr: e.target.value,
                        }))
                      }
                      placeholder="اكتب نص السؤال بالعربية..."
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-2.5 text-sm font-semibold text-white outline-none focus:border-emerald-400"
                    />

                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const lockedOpt = opt.selectedCount > 0;
                        const canDeleteOpt = q.options.length > MIN_OPTIONS && !lockedOpt;
                        return (
                          <div
                            key={opt.clientKey}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition-colors ${
                              opt.isCorrect
                                ? "border-emerald-500/60 bg-emerald-500/10"
                                : "border-slate-800 bg-[#111922]"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`correct_${q.clientKey}`}
                              checked={opt.isCorrect}
                              onChange={() => setCorrectOption(q.clientKey, opt.clientKey)}
                              aria-label={`تحديد الخيار ${optIdx + 1} كإجابة صحيحة`}
                              className="h-4 w-4 shrink-0 cursor-pointer accent-emerald-500"
                            />
                            <input
                              type="text"
                              value={opt.optionTextAr}
                              onChange={(e) =>
                                updateQuestion(q.clientKey, (curr) => ({
                                  ...curr,
                                  options: curr.options.map((item) =>
                                    item.clientKey === opt.clientKey
                                      ? { ...item, optionTextAr: e.target.value }
                                      : item
                                  ),
                                }))
                              }
                              placeholder={`الخيار ${optIdx + 1}`}
                              className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
                            />
                            {opt.isCorrect ? (
                              <span className="shrink-0 text-[11px] font-semibold text-emerald-300">
                                صحيحة
                              </span>
                            ) : null}
                            {lockedOpt ? (
                              <span
                                title={`اختاره ${opt.selectedCount} طالب`}
                                className="shrink-0 text-[10px] text-amber-300"
                              >
                                ({opt.selectedCount})
                              </span>
                            ) : null}
                            <button
                              type="button"
                              disabled={!canDeleteOpt}
                              title={
                                lockedOpt
                                  ? "لا يمكن حذف خيار مرتبط بإجابات طلاب"
                                  : q.options.length <= MIN_OPTIONS
                                    ? "يجب بقاء خيارين على الأقل"
                                    : "حذف الخيار"
                              }
                              onClick={() => deleteOption(q.clientKey, opt.clientKey)}
                              className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-slate-400 hover:bg-rose-500/20 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              ×
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={q.options.length >= MAX_OPTIONS}
                        onClick={() => addOption(q.clientKey)}
                        className="rounded-lg border border-slate-700 bg-[#111922] px-3 py-1 text-xs text-slate-300 hover:border-emerald-400 hover:text-emerald-200 disabled:opacity-40"
                      >
                        + إضافة خيار
                      </button>
                      {q.explanationAr ? (
                        <span className="text-[11px] text-amber-200/85">
                          توضيح المسودة (للمراجعة فقط): {q.explanationAr}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* شريط الإضافة والحفظ / النشر */}
          <div className="rounded-2xl border border-slate-800 bg-[#0b1116] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={questions.length >= MAX_QUESTIONS}
                onClick={() => addQuestion("mcq")}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
              >
                + سؤال اختيار من متعدد
              </button>
              <button
                type="button"
                disabled={questions.length >= MAX_QUESTIONS}
                onClick={() => addQuestion("true_false")}
                className="rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400 disabled:opacity-40"
              >
                + سؤال صواب وخطأ
              </button>
            </div>

            {examId && completedAttemptsCount > 0 ? (
              <label className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={regradeExistingAttempts}
                  onChange={(e) => setRegradeExistingAttempts(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-amber-500"
                />
                <span className="leading-relaxed">
                  <strong>
                    إعادة احتساب درجات المحاولات المكتملة ({completedAttemptsCount}) وفق الإجابات
                    والدرجات الجديدة
                  </strong>
                  <br />
                  <span className="text-amber-200/80">
                    اتركه غير مفعّل عند تصحيح الأخطاء الإملائية فقط، وفعّله عند تغيير الإجابة الصحيحة
                    أو الدرجات أو إضافة سؤال جديد.
                  </span>
                </span>
              </label>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {!examId ? (
                <button
                  type="button"
                  disabled={saving || generating}
                  onClick={() => void handlePublishDraft()}
                  className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-700/25 hover:bg-emerald-500 disabled:opacity-60"
                >
                  {saving ? "جاري النشر والحفظ..." : "نشر وحفظ الاختبار"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || (!isDirty && !regradeExistingAttempts)}
                  onClick={() => void handleSavePublishedEdits()}
                  className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-700/25 hover:bg-emerald-500 disabled:opacity-50"
                >
                  {saving ? "جاري حفظ التعديلات..." : "حفظ التعديلات على الاختبار"}
                </button>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {savePopup ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-6 text-center shadow-2xl ${
              savePopup.type === "success"
                ? "border-emerald-500/40 bg-[#0f1a18] text-emerald-200"
                : "border-rose-500/40 bg-[#1c1014] text-rose-200"
            }`}
          >
            <div className="mb-3 text-base font-bold">{savePopup.text}</div>
            <button
              type="button"
              onClick={() => setSavePopup(null)}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              حسناً
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
