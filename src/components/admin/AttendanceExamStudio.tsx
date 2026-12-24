"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  extractAttendanceIdentity,
  extractDisplayCourseName,
} from "@/lib/attendance-session-key";

export type StudioOption = {
  id?: string;
  optionTextAr?: string;
  textAr?: string;
  isCorrect?: boolean;
};

export type StudioQuestion = {
  id?: string;
  questionTextAr?: string;
  questionTextEn?: string;
  questionType?: string;
  points?: number;
  explanationAr?: string;
  explanation?: string;
  options?: StudioOption[] | string[];
  correctIndex?: number;
};

export type StudioExamData = {
  id: string;
  titleAr: string;
  titleEn?: string;
  passingScorePercentage: number;
  maxAttempts: number;
  questions: StudioQuestion[];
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

function normalizeOptions(q: StudioQuestion): Array<{ label: string; isCorrect: boolean }> {
  if (Array.isArray(q.options) && q.options.length > 0) {
    return q.options.map((opt, idx) => {
      if (typeof opt === "string") {
        return { label: opt, isCorrect: q.correctIndex === idx };
      }
      return {
        label: opt.optionTextAr ?? opt.textAr ?? "",
        isCorrect: Boolean(opt.isCorrect) || q.correctIndex === idx,
      };
    });
  }
  return [];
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

  const [examId, setExamId] = useState<string | null>(initialExamId ?? null);
  const [examData, setExamData] = useState<StudioExamData | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editPassingScore, setEditPassingScore] = useState(60);
  const [editMaxAttempts, setEditMaxAttempts] = useState(1);

  const [generating, setGenerating] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savePopup, setSavePopup] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  async function fetchExamById(targetId: string, fallbackTitle?: string) {
    if (!targetId) return;
    setLoadingExam(true);
    try {
      const res = await fetch("/api/admin/exams/" + encodeURIComponent(targetId));
      if (!res.ok) return;
      const raw = await res.json();
      const normalized = normalizeExamPayload(
        raw,
        targetId,
        fallbackTitle || sessionTitle || "اختبار الحصة الحضورية"
      );
      setExamData((prev) => {
        if (normalized.questions.length > 0 || !prev || prev.questions.length === 0) {
          return normalized;
        }
        return { ...normalized, questions: prev.questions };
      });
      setEditTitle(normalized.titleAr);
      setEditPassingScore(normalized.passingScorePercentage);
      setEditMaxAttempts(normalized.maxAttempts);
    } finally {
      setLoadingExam(false);
    }
  }

  useEffect(() => {
    if (!initialExamId || initialExamId === examId) return;
    const id = window.setTimeout(() => {
      setExamId(initialExamId);
      void fetchExamById(initialExamId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [initialExamId, examId, fetchExamById]);

  async function handleGenerateExam() {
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

    setGenerating(true);
    try {
      const titleDefault = attendancePrefix
        ? `اختبار: ${attendancePrefix}`
        : sessionTitle?.trim()
          ? `اختبار: ${sessionTitle.trim()}`
          : "اختبار الحصة الحضورية";

      // 1. إنشاء سجل الاختبار المستقل
      const createRes = await fetch("/api/admin/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          titleAr: titleDefault,
          passingScorePercentage: editPassingScore || 60,
          maxAttempts: editMaxAttempts || 1,
          isAttendanceExam: true,
          attendanceSessionId: sessionId ?? undefined,
        }),
      });
      const createJson = (await createRes.json()) as { id?: string; examId?: string; error?: string };
      if (!createRes.ok) {
        setErrorBanner(createJson.error ?? "تعذر إنشاء سجل الاختبار.");
        return;
      }
      const createdId = createJson.id ?? createJson.examId;
      if (!createdId) {
        setErrorBanner("لم يتم استلام معرف الاختبار الجديد.");
        return;
      }

      // 2. توليد الأسئلة بالذكاء الاصطناعي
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
      const aiJson = (await aiRes.json()) as {
        error?: string;
        suggestedTitleAr?: string;
        suggestedTitleEn?: string;
        questions?: StudioQuestion[];
      };
      if (!aiRes.ok) {
        setErrorBanner(aiJson.error ?? "تعذر توليد الأسئلة بالذكاء الاصطناعي.");
        return;
      }

      const generatedQuestions = Array.isArray(aiJson.questions) ? aiJson.questions : [];
      const finalTitle = aiJson.suggestedTitleAr?.trim()
        ? composeExamTitle(aiJson.suggestedTitleAr, effectiveCourseName, effectiveCouncilNumber)
        : titleDefault;

      // 3. حفظ الأسئلة المولّدة في الاختبار إن أمكن
            if (generatedQuestions.length > 0) {
        await saveQuestionsAndLink(createdId, generatedQuestions, finalTitle);
      }

      // 4. ربط الاختبار بالجلسة الحضورية إن وُجدت
      if (sessionId) {
        await fetch(`/api/admin/attendance/sessions/${sessionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ examId: createdId }),
        }).catch(() => null);
      }

      setExamId(createdId);
      const immediatePreview: StudioExamData = {
        id: createdId,
        titleAr: finalTitle,
        titleEn: aiJson.suggestedTitleEn,
        passingScorePercentage: editPassingScore || 60,
        maxAttempts: editMaxAttempts || 1,
        questions: generatedQuestions,
      };
      setExamData(immediatePreview);
      setEditTitle(finalTitle);
      setStatusBanner("تم انشاء الاختبار");
      onExamCreated?.(createdId, "تم انشاء الاختبار");

      await fetchExamById(createdId, finalTitle);
    } finally {
      setGenerating(false);
    }
  }

    async function saveQuestionsAndLink(targetExamId: string, sourceQuestions: StudioQuestion[], titleOverride?: string) {
    const fallbackTitle = examData?.titleAr ?? "اختبار الحصة الحضورية";
    const payloadQuestions = sourceQuestions.map((q, index) => {
      const normalized = normalizeOptions(q);
      const opts = normalized.map((opt) => ({
        optionTextAr: opt.label,
        optionTextEn: null as string | null,
        isCorrect: Boolean(opt.isCorrect),
      }));
      if (opts.length > 0 && !opts.some((o) => o.isCorrect)) {
        opts[0].isCorrect = true;
      }
      return {
        orderIndex: index,
        questionTextAr: (q.questionTextAr ?? "").trim(),
        questionTextEn: q.questionTextEn ?? null,
        points: q.points ?? defaultPoints,
        explanationAr: q.explanationAr ?? q.explanation ?? null,
        options: opts,
      };
    });

    const bulkRes = await fetch("/api/admin/exams/" + encodeURIComponent(targetExamId) + "/questions/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        titleAr: titleOverride ?? fallbackTitle,
        questions: payloadQuestions,
      }),
    });

    const bulkJson = (await bulkRes.json().catch(() => ({}))) as { error?: string };
    if (!bulkRes.ok) {
      throw new Error(bulkJson.error ?? "تعذر حفظ الأسئلة في قاعدة البيانات.");
    }

    if (sessionId) {
      await fetch("/api/admin/attendance/sessions/" + encodeURIComponent(sessionId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: targetExamId }),
      }).catch(() => null);
    }
  }
  async function handleSaveQuestionsToSession() {
    if (!examId) return;
    const currentQuestions = examData?.questions ?? [];
    if (currentQuestions.length === 0) {
      setSavePopup({ type: "error", text: "لا توجد أسئلة لحفظها ضمن المجلس." });
      return;
    }
    setSavingSettings(true);
    setSavePopup(null);
    setErrorBanner(null);
    try {
      await saveQuestionsAndLink(examId, currentQuestions, editTitle.trim() || examData?.titleAr);
      await fetchExamById(examId, editTitle.trim() || examData?.titleAr);
      setSavePopup({ type: "success", text: "تم حفظ الأسئلة ضمن المجلس بنجاح" });
      window.setTimeout(() => setSavePopup(null), 3500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ الأسئلة ضمن المجلس.";
      setSavePopup({ type: "error", text: msg });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveSettings() {
    if (!examId) return;
    setSavingSettings(true);
    setSavePopup(null);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/admin/exams/" + encodeURIComponent(examId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titleAr: editTitle.trim() || "اختبار الحصة الحضورية",
          passingScorePercentage: editPassingScore,
          maxAttempts: editMaxAttempts,
        }),
      });
      if (!res.ok) {
        setErrorBanner("تعذر حفظ إعدادات الاختبار.");
        setSavePopup({ type: "error", text: "تعذر حفظ إعدادات الاختبار." });
        return;
      }
      setSavePopup({ type: "success", text: "تم حفظ إعدادات الاختبار بنجاح" });
      window.setTimeout(() => setSavePopup(null), 3500);
      setStatusBanner("تم حفظ إعدادات الاختبار.");
      await fetchExamById(examId, editTitle);
    } catch {
      setSavePopup({ type: "error", text: "تعذر حفظ الإعدادات." });
    } finally {
      setSavingSettings(false);
    }
  }
  const questions = examData?.questions ?? [];

  return (
    <div dir="rtl" className="space-y-5">
      {/* بطاقة إعدادات وتوليد الاختبار المضمّنة */}
      <div className="rounded-2xl border border-emerald-500/30 bg-[#0b1116] overflow-hidden">
        <div className="flex flex min-w-0-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <div className="text-sm font-bold text-emerald-300">
              قائمة توليد اختبارات الدروس الحضورية
            </div>
            <div className="text-xs text-slate-400">
              ضبط الصيغة، الخيارات، الصعوبة، التشكيل، والدرجات ثم التوليد والعرض في نفس الصفحة.
            </div>
          </div>
          <div className="flex flex min-w-0-wrap items-center gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateExam()}
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {generating ? "جاري توليد الاختبار..." : "توليد اختبار مستقل بالذكاء الاصطناعي"}
            </button>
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
                سيُضاف تلقائيًا إلى عنوان الاختبار:{" "}
                <span className="font-semibold text-emerald-200">{attendancePrefix}</span>
              </p>
            ) : null}
                      <div className="space-y-2">
            <div className="flex flex min-w-0-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-300">تفريغ الحصة الحضورية</span>
              {onSaveTranscript ? (
                <button
                  type="button"
                  disabled={savingTranscript}
                  onClick={async () => {
                    setSavingTranscript(true);
                    try { await onSaveTranscript(); } finally { setSavingTranscript(false); }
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid min-w-0-cols-6">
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

            <div className="flex flex-col gap-3 sm:flex min-w-0-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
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
          </div>
        ) : null}
      </div>

      {/* رسالة الحالة الوحيدة المطلوبة عند الإنشاء */}
      {statusBanner ? (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200">
          {statusBanner}
        </div>
      ) : null}

      {errorBanner ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {errorBanner}
        </div>
      ) : null}

      {/* عرض الأسئلة المولّدة وإعدادات الاختبار مباشرة في الصفحة */}
      {examId && (loadingExam || questions.length > 0) ? (
        <section className="rounded-2xl border border-emerald-500/30 bg-[#111922] p-6 space-y-5">
          <div className="flex flex min-w-0-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-white">
                {examData?.titleAr ?? "اختبار الحصة الحضورية"}
              </h3>
              <p className="text-xs text-slate-400">
                عدد الأسئلة المعروضة: {questions.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void fetchExamById(examId, examData?.titleAr)}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              تحديث الأسئلة
            </button>
          </div>

          {loadingExam && questions.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">جاري تحميل الأسئلة...</p>
          ) : questions.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-400">
              لم تُرجع خدمة التوليد أسئلة بعد. اضغط «تحديث الأسئلة» أو أعد التوليد.
            </p>
          ) : (
            <div className="space-y-4">
              {questions.map((q, idx) => {
                const opts = normalizeOptions(q);
                const explanation = q.explanationAr ?? q.explanation;
                return (
                  <div
                    key={q.id ?? idx}
                    className="rounded-2xl border border-emerald-500/25 bg-[#0b1116] p-5 space-y-3"
                  >
                    <div className="flex min-w-0 items-center justify-between gap-3 text-xs text-emerald-300">
                      <span className="font-bold">السؤال {idx + 1}</span>
                      <span className="rounded-lg border border-slate-700 bg-[#111922] px-2.5 py-1 text-slate-200">
                        الدرجة: {q.points ?? defaultPoints}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#111922] px-4 py-3 text-sm font-semibold text-white">
                      {q.questionTextAr ?? "سؤال بدون نص"}
                    </div>
                    {opts.length > 0 ? (
                      <div className="space-y-2">
                        {opts.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm ${
                              opt.isCorrect
                                ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-200"
                                : "border-slate-800 bg-[#111922] text-slate-300"
                            }`}
                          >
                            <span
                              className={`h-3.5 w-3.5 rounded-full border ${
                                opt.isCorrect
                                  ? "border-emerald-400 bg-emerald-400"
                                  : "border-slate-500"
                              }`}
                            />
                            <span className="flex-1">{opt.label}</span>
                            {opt.isCorrect ? (
                              <span className="text-xs text-emerald-300">إجابة صحيحة</span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {explanation ? (
                      <div className="rounded-xl border border-slate-800 bg-[#111922]/80 px-4 py-2.5 text-xs text-amber-200/90">
                        التوضيح: {explanation}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {questions.length > 0 ? (<div className="rounded-2xl border border-slate-800 bg-[#0b1116] p-5 space-y-4"><div className="text-sm font-bold text-emerald-300">إعدادات الاختبار</div>
            <div className="grid gap-3 sm:grid min-w-0-cols-3">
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
                  onChange={(e) => setEditPassingScore(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>الحد الأقصى للمحاولات</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={editMaxAttempts}
                  onChange={(e) => setEditMaxAttempts(Number(e.target.value) || 1)}
                  className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
            </div>
            <div className="flex min-w-0 justify-end">
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {savingSettings ? "جاري الحفظ..." : "حفظ الإعدادات"}
              </button>
            </div>
          </div>) : null}
        </section>
      ) : null}
      {savePopup ? (
        <div className="fixed inset-0 z-50 flex min-w-0 items-center justify-center bg-black/50 p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-6 text-center shadow-2xl ${
              savePopup.type === "success"
                ? "border-emerald-500/40 bg-[#0f1a18] text-emerald-200"
                : "border-rose-500/40 bg-[#1c1014] text-rose-200"
            }`}
          >
            <div className="text-base font-bold mb-3">{savePopup.text}</div>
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
