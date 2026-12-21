"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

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
  expiresAt: string;
  isOpen: boolean;
  createdAt: string;
  course: { titleAr: string };
  lesson: { titleAr: string } | null;
  _count: { records: number };
};

type RosterRecord = {
  id: string;
  status: string;
  method: string;
  verifiedAt: string;
  student: { id: string; name: string | null; email: string | null };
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
  const [latestCode, setLatestCode] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const filteredExams = useMemo(() => {
    if (!courseId) return exams;
    return exams.filter((exam) => exam.courseId === courseId);
  }, [exams, courseId]);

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
    const data = (await res.json()) as { session?: { records?: RosterRecord[] } };
    setRecords(data.session?.records ?? []);
  }

  useEffect(() => {
    void Promise.all([loadOptions(), loadSessions()]);
  }, []);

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
          courseId: courseId.trim(),
          examId: examId.trim() || null,
          title: title.trim(),
          durationMinutes,
        }),
      });
      const data = (await res.json()) as { code?: string; error?: string };
      if (!res.ok) {
        setMessage(data.error ?? "تعذر إنشاء الجلسة.");
        return;
      }
      setLatestCode(data.code ?? null);
      setTitle("");
      setMessage("تم إنشاء الجلسة وتوليد الرمز بنجاح.");
      await loadSessions();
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

  return (
    <main dir="rtl" className="min-h-screen bg-[#0b1116] text-slate-100 px-4 py-10">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="rounded-2xl border border-slate-800 bg-[#111922] p-6">
          <h1 className="text-2xl font-bold text-white">إدارة جلسات الحضور والاختبارات الحضورية</h1>
          <p className="mt-1 text-sm text-slate-400">
            أنشئ جلسة درس حضوري، اربطها باختبار الدرس، راقب الحضور لحظيًا، وأغلق باب الدخول عند انتهاء المجلس.
          </p>
        </header>

        <section className="rounded-2xl border border-emerald-500/20 bg-[#111922] p-6">
          <h2 className="mb-4 text-lg font-semibold text-emerald-300">إنشاء جلسة حضور جديدة</h2>
          <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
            <select
              required
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setExamId("");
              }}
              aria-label="اختر الدورة"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            >
              <option value="">اختر الدورة...</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.titleAr}
                </option>
              ))}
            </select>

            <select
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              aria-label="اختر الاختبار المرتبط"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            >
              <option value="">بدون ربط باختبار (اختياري)</option>
              {filteredExams.map((exam) => (
                <option key={exam.id} value={exam.id}>
                  {exam.titleAr}
                </option>
              ))}
            </select>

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
                        عرض الكشف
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
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <h2 className="text-lg font-semibold text-white">كشف الحضور</h2>
            {!selectedId ? (
              <p className="text-sm text-slate-400">اختر جلسة لعرض الطلاب الموثّقين.</p>
            ) : records.length === 0 ? (
              <p className="text-sm text-slate-400">لم يوثّق أي طالب حضوره في هذه الجلسة بعد.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {records.map((r) => (
                  <li key={r.id} className="rounded-lg border border-slate-800 bg-[#0b1116] p-3">
                    <div className="font-medium text-white">{r.student.name ?? r.student.email ?? r.student.id}</div>
                    <div className="text-xs text-slate-400">
                      {new Date(r.verifiedAt).toLocaleString("ar-DZ")} • {r.method}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}