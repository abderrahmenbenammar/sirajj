"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ShieldCheck, Sparkles, QrCode, FileText, Save } from "lucide-react";
import QRCode from "qrcode";

type CourseOption = {
  id: string;
  titleAr: string;
};

type ExamOption = {
  id: string;
  courseId: string;
  titleAr: string;
  courseTitleAr?: string;
};

type SessionItem = {
  id: string;
  title: string;
  courseId: string;
  lessonId: string | null;
  standaloneExamId: string | null;
  transcriptText: string | null;
  expiresAt: string;
  isOpen: boolean;
  createdAt: string;
  course: { titleAr: string };
  lesson: { titleAr: string } | null;
  _count: { records: number };
};

type ExamPreviewOption = {
  id?: string;
  optionTextAr?: string;
  textAr?: string;
  isCorrect?: boolean;
};

type ExamPreviewQuestion = {
  id?: string;
  questionTextAr?: string;
  explanationAr?: string | null;
  explanation?: string | null;
  options?: ExamPreviewOption[];
};

type ExamPreview = {
  id: string;
  titleAr?: string;
  titleEn?: string;
  passingScorePercentage?: number;
  maxAttempts?: number | null;
  questions?: ExamPreviewQuestion[];
  quizzes?: ExamPreviewQuestion[];
};
type RosterRecord = {
  id: string;
  status: string;
  method: string;
  verifiedAt: string;
  student: {
    id: string;
    fullName: string | null;
    email: string | null;
    attendanceVerifiedCount: number;
  };
};

export default function AdminAttendancePage() {
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [records, setRecords] = useState<RosterRecord[]>([]);

  const [courseId, setCourseId] = useState("");
  const [examId, setExamId] = useState("");
  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [transcriptText, setTranscriptText] = useState("");
  const [questionCount, setQuestionCount] = useState(8);
  const [aiStudioOpen, setAiStudioOpen] = useState(true);
  const [questionFormat, setQuestionFormat] = useState<"mcq" | "mixed" | "true_false">("mixed");
  const [optionsCount, setOptionsCount] = useState(4);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [diacriticsMode, setDiacriticsMode] = useState<"none" | "light" | "full">("full");
  const [defaultPoints, setDefaultPoints] = useState(1);
  const [focusInstructions, setFocusInstructions] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  const [latestCode, setLatestCode] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);
  const [examModalLoading, setExamModalLoading] = useState(false);
  const [examPreview, setExamPreview] = useState<ExamPreview | null>(null);
  const [editExamTitle, setEditExamTitle] = useState("");
  const [editPassingScore, setEditPassingScore] = useState(60);
  const [editMaxAttempts, setEditMaxAttempts] = useState(1);
  const [savingExamSettings, setSavingExamSettings] = useState(false);
  const [examModalNotice, setExamModalNotice] = useState<string | null>(null);

  const filteredExams = useMemo(() => {
    if (!courseId) return exams;
    return exams.filter((exam) => exam.courseId === courseId);
  }, [exams, courseId]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? null,
    [sessions, selectedId]
  );

  const portalUrl = useMemo(() => {
    if (typeof window === "undefined") return "https://www.syraj.me/attendance";
    return `${window.location.origin}/attendance`;
  }, []);

  async function loadOptions() {
    const [coursesRes, examsRes] = await Promise.all([
      fetch("/api/admin/courses", { cache: "no-store" }),
      fetch("/api/admin/exams", { cache: "no-store" }),
    ]);

    if (coursesRes.ok) {
      const data = (await coursesRes.json()) as { courses?: CourseOption[] };
      const list = data.courses ?? [];
      setCourses(list);
      if (list.length > 0) {
        setCourseId((prev) => prev || list[0].id);
      }
    }

    if (examsRes.ok) {
      const data = (await examsRes.json()) as ExamOption[] | { exams?: ExamOption[] };
      const list = Array.isArray(data) ? data : data.exams ?? [];
      setExams(list);
    }
  }

  async function loadSessions() {
    const res = await fetch("/api/admin/attendance/sessions", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { sessions?: SessionItem[] };
    setSessions(data.sessions ?? []);
  }

  async function loadRoster(sessionId: string) {
    setSelectedId(sessionId);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      session?: {
        records?: RosterRecord[];
        transcriptText?: string | null;
        standaloneExamId?: string | null;
      };
    };
    setRecords(data.session?.records ?? []);
    if (typeof data.session?.transcriptText === "string") {
      setTranscriptText(data.session.transcriptText);
    }
    if (data.session?.standaloneExamId) {
      setExamId(data.session.standaloneExamId);
    }
  }

  useEffect(() => {
    void Promise.all([loadOptions(), loadSessions()]);
  }, []);

  useEffect(() => {
    if (!portalUrl) return;
    QRCode.toDataURL(portalUrl, { width: 180, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [portalUrl]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    setLatestCode(null);
    try {
      const res = await fetch("/api/admin/attendance/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: (courseId || courses[0]?.id || "").trim(),
          examId: examId.trim() || null,
          transcriptText: transcriptText.trim() || null,
          title: title.trim(),
          durationMinutes,
        }),
      });
      const data = (await res.json()) as { code?: string; error?: string; session?: SessionItem };
      if (!res.ok) {
        setMessage(data.error ?? "تعذر إنشاء الجلسة.");
        return;
      }
      setLatestCode(data.code ?? null);
      setTitle("");
      setMessage("تم إنشاء الجلسة وتوليد الرمز بنجاح.");
      await loadSessions();
      if (data.session?.id) {
        await loadRoster(data.session.id);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(sessionId: string, action: "close" | "open" | "rotate" | "extend") {
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, extraMinutes: 15 }),
    });
    const data = (await res.json()) as { code?: string; error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر تحديث الجلسة.");
      return;
    }
    if (action === "rotate" && data.code) {
      setLatestCode(data.code);
      setMessage(`تم تدوير الرمز للجلسة. الرمز الجديد: ${data.code}`);
    } else {
      setMessage("تم تحديث حالة الجلسة بنجاح.");
    }
    await loadSessions();
    if (selectedId === sessionId) {
      await loadRoster(sessionId);
    }
  }
  async function handleDelete(sessionId: string, sessionTitle: string) {
    if (typeof window !== "undefined") {
      const ok = window.confirm(`هل أنت متأكد من حذف الجلسة "${sessionTitle}" وسجلات حضورها؟`);
      if (!ok) return;
    }
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, {
      method: "DELETE",
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر حذف الجلسة.");
      return;
    }
    if (selectedId === sessionId) {
      setSelectedId(null);
      setRecords([]);
    }
    setMessage("تم حذف الجلسة بنجاح.");
    await loadSessions();
  }
  async function handleOpenExamModal(targetExamId: string) {
    setExamModalLoading(true);
    setExamPreview(null);
    try {
      const res = await fetch(`/api/admin/exams/${targetExamId}`, { cache: "no-store" });
      if (!res.ok) {
        setMessage("تعذر تحميل تفاصيل الاختبار.");
        return;
      }
      const data = (await res.json()) as ExamPreview;
      setExamPreview(data);
      setEditExamTitle(data.titleAr ?? "");
      setEditPassingScore(data.passingScorePercentage ?? 60);
      setEditMaxAttempts(data.maxAttempts ?? 1);
      setExamModalNotice(null);
    } catch {
      setMessage("تعذر تحميل تفاصيل الاختبار.");
      } finally {
      setExamModalLoading(false);
    }
  }
  async function handleSaveExamSettings() {
    if (!examPreview?.id) return;
    setSavingExamSettings(true);
    setExamModalNotice(null);
    try {
      const res = await fetch(`/api/admin/exams/${examPreview.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titleAr: editExamTitle.trim() || examPreview.titleAr,
          passingScorePercentage: Math.min(Math.max(Number(editPassingScore) || 60, 0), 100),
          maxAttempts: Math.min(Math.max(Number(editMaxAttempts) || 1, 1), 20),
        }),
      });
      if (!res.ok) {
        setExamModalNotice("تعذر حفظ إعدادات الاختبار.");
        return;
      }
      setExamPreview((prev) =>
        prev
          ? {
              ...prev,
              titleAr: editExamTitle.trim() || prev.titleAr,
              passingScorePercentage: Number(editPassingScore) || 60,
              maxAttempts: Number(editMaxAttempts) || 1,
            }
          : prev
      );
      setExamModalNotice("تم حفظ إعدادات الاختبار بنجاح.");
      await loadOptions();
    } finally {
      setSavingExamSettings(false);
    }
  }




  async function handleSaveTranscript() {
    if (!selectedId) {
      setMessage("اختر جلسة أولًا لحفظ التفريغ.");
      return;
    }
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${selectedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_transcript",
        transcriptText,
        standaloneExamId: examId || null,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر حفظ التفريغ.");
      return;
    }
    setMessage("تم حفظ تفريغ درس الحصة الحضورية بنجاح.");
    await loadSessions();
  }

  async function handleGenerateAiExam() {
    if (!transcriptText.trim() || transcriptText.trim().length < 40) {
      setMessage("أدخل تفريغًا واضحًا لدرس الحصة (40 حرفًا على الأقل) لتوليد الأسئلة.");
      return;
    }
    setAiLoading(true);
    setMessage(null);
    try {
      const targetCourseId = courseId || courses[0]?.id;
      if (!targetCourseId) {
        setMessage("تعذر تحديد دورة مرجعية لتوليد الاختبار.");
        return;
      }

      const examTitle = selectedSession
        ? `اختبار مجلس: ${selectedSession.title}`
        : `اختبار حضوري مستقل (${new Date().toLocaleDateString("ar-DZ")})`;

      const createRes = await fetch("/api/admin/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId,
          titleAr: examTitle,
          titleEn: "Attendance Session Exam",
          passingScorePercentage: 60,
          maxAttempts: 1,
        }),
      });
      const createdExam = (await createRes.json()) as { id?: string; error?: string };
      if (!createRes.ok || !createdExam.id) {
        setMessage(createdExam.error ?? "تعذر إنشاء الاختبار المستقل.");
        return;
      }

      const aiRes = await fetch("/api/admin/exams/generate-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId,
          avoidExamId: createdExam.id,
          sourceMode: "text",
          sourceText: transcriptText,
          questionCount,
          questionFormat,
          difficulty,
          diacriticsMode,
          questionStyles: ["recall", "comprehension"],
          strictSourceOnly: true,
          qualityReview: true,
          includeExplanation: true,
          shuffleOptions: true,
          optionsCount,
          defaultPoints,
          focusInstructions,
          suggestTitle: false,
        }),
      });
      const aiData = (await aiRes.json()) as { error?: string; count?: number };
      if (!aiRes.ok) {
        setMessage(aiData.error ?? "تعذر توليد الأسئلة بالذكاء الاصطناعي.");
        return;
      }

      setExamId(createdExam.id);
      void handleOpenExamModal(createdExam.id);
      if (selectedId) {
        await fetch(`/api/admin/attendance/sessions/${selectedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_transcript",
            transcriptText,
            standaloneExamId: createdExam.id,
          }),
        });
      }

      await Promise.all([loadOptions(), loadSessions()]);
      setMessage(`تم توليد ${aiData.count ?? questionCount} سؤالًا وربط الاختبار المستقل بالجلسة بنجاح.`);
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <main dir="rtl" className="min-h-screen bg-[#0b1116] text-slate-100 px-4 py-10">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="rounded-2xl border border-slate-800 bg-[#111922] p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">إدارة جلسات الحضور والاختبارات الحضورية</h1>
            <p className="mt-1 text-sm text-slate-400">
              أنشئ مجلسًا حضوريًا مستقلًا، فرّغ الدرس وولّد الأسئلة بالذكاء الاصطناعي، وراقب نشاط الطلاب وشارة التوثيق.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowQr((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <QrCode className="h-4 w-4" />
            {showQr ? "إخفاء QR القاعة" : "عرض QR القاعة"}
          </button>
        </header>

        {showQr ? (
          <section className="rounded-2xl border border-emerald-500/30 bg-[#111922] p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="text-base font-bold text-emerald-300">رمز QR السريع لبوابة الحضور</div>
              <p className="text-sm text-slate-300">
                يمسح الطلاب هذا الرمز للدخول إلى <span dir="ltr" className="font-mono text-emerald-300">{portalUrl}</span> ثم يُدخلون الرمز المخصص منك.
              </p>
              {latestCode ? (
                <div className="text-xs text-amber-300">
                  الرمز النشط حاليًا: <span dir="ltr" className="font-mono font-bold tracking-widest">{latestCode}</span>
                </div>
              ) : null}
            </div>
            <img
              src={qrDataUrl || undefined}
              alt="QR بوابة الحضور"
              width={180}
              height={180}
              className="rounded-xl border border-slate-700 bg-white p-2"
            />
          </section>
        ) : null}

        <section className="rounded-2xl border border-emerald-500/20 bg-[#111922] p-6">
          <h2 className="mb-4 text-lg font-semibold text-emerald-300">إنشاء جلسة حضور جديدة</h2>
          <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="عنوان المجلس أو الدرس الحضوري"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            />
            <input
              type="number"
              min={2}
              max={180}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 20)}
              placeholder="مدة الصلاحية بالدقائق"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            />
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {loading ? "جاري الإنشاء..." : "توليد رمز الجلسة وفتحها"}
              </button>
            </div>
          </form>

          {latestCode ? (
            <div className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-center">
              <div className="text-xs text-emerald-200">رمز الجلسة النشط (يُعرض مرة واحدة)</div>
              <div dir="ltr" className="mt-1 font-mono text-3xl font-bold tracking-[0.35em] text-emerald-300">
                {latestCode}
              </div>
            </div>
          ) : null}

          {message ? (
            <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-sm text-slate-200">
              {message}
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <FileText className="h-5 w-5 text-emerald-400" />
              تفريغ الحصة الحضورية وتوليد الاختبار المستقل بالذكاء الاصطناعي
            </h2>
            {selectedSession ? (
              <span className="text-xs text-emerald-300">الجلسة المحددة: {selectedSession.title}</span>
            ) : null}
          </div>

          <textarea
            rows={6}
            value={transcriptText}
            onChange={(e) => setTranscriptText(e.target.value)}
            placeholder="الصق هنا تفريغ درس الحصة الحضورية أو ملخصه العلمي لتوليد أسئلة اختبار مستقلة..."
            className="w-full rounded-xl border border-slate-700 bg-[#0b1116] p-4 text-sm leading-relaxed outline-none focus:border-emerald-400"
          />

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-300">
              عدد الأسئلة:
              <input
                type="number"
                min={3}
                max={25}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value) || 8)}
                className="mr-2 w-20 rounded-lg border border-slate-700 bg-[#0b1116] px-2.5 py-1.5 text-sm"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleSaveTranscript()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-600 px-4 py-2 text-sm font-medium text-slate-100 hover:border-emerald-400"
            >
              <Save className="h-4 w-4" />
              حفظ التفريغ
            </button>

            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleGenerateAiExam()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {aiLoading ? "جاري توليد الأسئلة..." : "توليد اختبار مستقل بالذكاء الاصطناعي"}
            </button>

            {examId ? (
              <button
                type="button"
                onClick={() => void handleOpenExamModal(examId)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                عرض الاختبار للمراجعة
              </button>
            ) : null}
          </div>
          <div className="rounded-2xl border border-emerald-500/25 bg-[#0b1116] overflow-hidden">
            <button
              type="button"
              onClick={() => setAiStudioOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-5 py-4 text-right hover:bg-slate-900/50"
            >
              <div>
                <div className="text-sm font-bold text-emerald-300">إنشاء اختبار حضوري بالذكاء الاصطناعي</div>
                <div className="text-xs text-slate-400">
                  توليد أسئلة اختبار مرتبطة بالمجلس مع ضبط الصيغة، الصعوبة، الضبط بالشكل، والدرجات في نفس الصفحة.
                </div>
              </div>
              <span className="text-xs text-emerald-300">{aiStudioOpen ? "إخفاء" : "إظهار"}</span>
            </button>

            {aiStudioOpen ? (
              <div className="border-t border-slate-800 p-5 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>صيغة الأسئلة</span>
                    <select
                      value={questionFormat}
                      onChange={(e) => setQuestionFormat(e.target.value as "mcq" | "mixed" | "true_false")}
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
                      onChange={(e) => setDifficulty(e.target.value as "easy" | "medium" | "hard")}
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
                      onChange={(e) => setDiacriticsMode(e.target.value as "none" | "light" | "full")}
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
                      onChange={(e) => setDefaultPoints(Number(e.target.value) || 1)}
                      className="w-full rounded-xl border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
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
        </section>

        <section className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <h2 className="text-lg font-semibold text-white">الجلسات الأخيرة</h2>
            {sessions.length === 0 ? (
              <p className="text-sm text-slate-400">لا توجد جلسات حضور مسجلة بعد.</p>
            ) : (
              sessions.map((s) => {
                const expired = new Date(s.expiresAt).getTime() <= Date.now();
                return (
                  <div
                    key={s.id}
                    className="rounded-xl border border-slate-800 bg-[#0b1116] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-white">{s.title}</div>
                      <div className="text-xs text-slate-400">
                        الدورة: {s.course.titleAr} • الحضور: {s._count.records} •{" "}
                        {s.isOpen && !expired ? "مفتوحة" : "مغلقة/منتهية"}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void loadRoster(s.id)}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 hover:border-emerald-400"
                      >
                        عرض الكشف والنشاط
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, "rotate")}
                        className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-amber-300 hover:bg-amber-500/10"
                      >
                        تدوير الرمز
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, "extend")}
                        className="rounded-lg border border-sky-500/40 px-3 py-1.5 text-sky-300 hover:bg-sky-500/10"
                      >
                        +15 دقيقة
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, s.isOpen ? "close" : "open")}
                        className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-rose-300 hover:bg-rose-500/10"
                      >
                        {s.isOpen ? "إغلاق" : "فتح"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(s.id, s.title)}
                        className="rounded-lg border border-red-600/50 bg-red-950/30 px-3 py-1.5 text-red-300 hover:bg-red-900/40"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <h2 className="text-lg font-semibold text-white">كشف الحضور ونشاط الطلاب</h2>
            {!selectedId ? (
              <p className="text-sm text-slate-400">اختر جلسة لعرض الطلاب الموثّقين.</p>
            ) : records.length === 0 ? (
              <p className="text-sm text-slate-400">لم يوثّق أي طالب حضوره في هذه الجلسة بعد.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {records.map((r) => (
                  <li key={r.id} className="rounded-lg border border-slate-800 bg-[#0b1116] p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-white">
                        {r.student.fullName ?? r.student.email ?? r.student.id}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        طالب حضوري موثّق ({r.student.attendanceVerifiedCount})
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {new Date(r.verifiedAt).toLocaleString("ar-DZ")} • طريقة التحقق: {r.method}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        
                </div>
                <button
                  type="button"
                  onClick={() => setShowExamModal(false)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-slate-500 hover:text-white"
                >
                  إغلاق
                </button>
              </div>

              {examModalLoading ? (
                <p className="py-8 text-center text-sm text-slate-400">جاري تحميل أسئلة الاختبار...</p>
              ) : (() => {
                const list = examPreview?.questions ?? examPreview?.quizzes ?? [];
                if (list.length === 0) {
                  return (
                    <p className="py-6 text-center text-sm text-slate-400">
                      لا توجد أسئلة محفوظة في هذا الاختبار بعد.
                    </p>
                  );
                }
                return (
                  <div className="space-y-4">
                    {list.map((q, idx) => (
                      <div key={q.id ?? idx} className="rounded-xl border border-slate-800 bg-[#0b1116] p-4 space-y-3">
                        <div className="font-semibold text-sm text-white leading-relaxed">
                          {idx + 1}. {q.questionTextAr ?? "سؤال بدون نص"}
                        </div>
                        {q.options && q.options.length > 0 ? (
                          <ul className="space-y-1.5 text-sm">
                            {q.options.map((opt, optIdx) => (
                              <li
                                key={opt.id ?? optIdx}
                                className={`rounded-lg border px-3 py-2 ${
                                  opt.isCorrect
                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
                                    : "border-slate-800 bg-[#111922] text-slate-300"
                                }`}
                              >
                                {opt.optionTextAr ?? opt.textAr ?? ""}
                                {opt.isCorrect ? " (إجابة صحيحة)" : ""}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {q.explanationAr || q.explanation ? (
                          <p className="text-xs text-amber-200/90">
                            التوضيح: {q.explanationAr ?? q.explanation}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                );
              })()}

                            <div className="rounded-xl border border-slate-800 bg-[#0b1116] p-4 space-y-3">
                <div className="text-sm font-semibold text-emerald-300">إعدادات الاختبار</div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="space-y-1 text-xs text-slate-300 sm:col-span-1">
                    <span>عنوان الاختبار</span>
                    <input
                      type="text"
                      value={editExamTitle}
                      onChange={(e) => setEditExamTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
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
                      className="w-full rounded-lg border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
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
                      className="w-full rounded-lg border border-slate-700 bg-[#111922] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>
                {examModalNotice ? (
                  <p className="text-xs text-emerald-300">{examModalNotice}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  disabled={savingExamSettings}
                  onClick={() => void handleSaveExamSettings()}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                >
                  {savingExamSettings ? "جاري الحفظ..." : "حفظ الإعدادات"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowExamModal(false)}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {/* قسم الاختبار المضمّن في الصفحة */}
        {examId ? (
          <section className="rounded-2xl border border-emerald-500/30 bg-[#111922] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-white">
                  {examPreview?.titleAr ?? "الاختبار المولّد للمجلس"}
                </h3>
                <p className="text-xs text-slate-400">
                  الأسئلة والخيارات والإعدادات معروضة مباشرة في نفس الصفحة دون نوافذ منبثقة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleOpenExamModal(examId)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                تحديث عرض الأسئلة
              </button>
            </div>

            {examModalLoading ? (
              <p className="py-6 text-center text-sm text-slate-400">جاري تحميل الأسئلة...</p>
            ) : (() => {
              const list = examPreview?.questions ?? examPreview?.quizzes ?? [];
              if (list.length === 0) {
                return (
                  <p className="py-4 text-center text-sm text-slate-400">
                    اضغط «تحديث عرض الأسئلة» لعرض الأسئلة المحفوظة لهذا الاختبار.
                  </p>
                );
              }
              return (
                <div className="space-y-4">
                  {list.map((q, idx) => (
                    <div
                      key={q.id ?? idx}
                      className="rounded-2xl border border-emerald-500/25 bg-[#0b1116] p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs text-emerald-300">
                        <span className="font-bold">السؤال {idx + 1}</span>
                        <span className="rounded-lg border border-slate-700 bg-[#111922] px-2.5 py-1 text-slate-200">
                          الدرجة: {defaultPoints}
                        </span>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-[#111922] px-4 py-3 text-sm font-semibold text-white">
                        {q.questionTextAr ?? "سؤال بدون نص"}
                      </div>
                      {q.options && q.options.length > 0 ? (
                        <div className="space-y-2">
                          {q.options.map((opt, optIdx) => (
                            <div
                              key={opt.id ?? optIdx}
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
                              <span className="flex-1">{opt.optionTextAr ?? opt.textAr ?? ""}</span>
                              {opt.isCorrect ? (
                                <span className="text-xs text-emerald-300">إجابة صحيحة</span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {q.explanationAr || q.explanation ? (
                        <div className="rounded-xl border border-slate-800 bg-[#111922]/80 px-4 py-2.5 text-xs text-amber-200/90">
                          التوضيح: {q.explanationAr ?? q.explanation}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
            })()}

            <div className="rounded-2xl border border-slate-800 bg-[#0b1116] p-5 space-y-4">
              <div className="text-sm font-bold text-emerald-300">إعدادات الاختبار</div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs text-slate-300">
                  <span>عنوان الاختبار</span>
                  <input
                    type="text"
                    value={editExamTitle}
                    onChange={(e) => setEditExamTitle(e.target.value)}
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-emerald-300">{examModalNotice ?? ""}</span>
                <button
                  type="button"
                  disabled={savingExamSettings}
                  onClick={() => void handleSaveExamSettings()}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {savingExamSettings ? "جاري الحفظ..." : "حفظ الإعدادات"}
                </button>
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}