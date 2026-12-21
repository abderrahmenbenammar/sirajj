"use client";

import { useEffect, useState, type FormEvent } from "react";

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
    void loadSessions();
  }, []);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);
    setLatestCode(null);
    setLoading(true);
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
        setMessage(`تعذّر إنشاء الجلسة (${data.error ?? res.status})`);
        return;
      }
      setLatestCode(data.code ?? null);
      setTitle("");
      setMessage("تم إنشاء الجلسة الحضورية وتوليد الرمز. انسخه الآن لأنه لن يُعرض مرة أخرى.");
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
      body: JSON.stringify({ action, extendMinutes: 15 }),
    });
    const data = (await res.json()) as { code?: string | null; error?: string };
    if (!res.ok) {
      setMessage(`تعذّر تنفيذ الإجراء (${data.error ?? res.status})`);
      return;
    }
    if (data.code) {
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
            <input
              type="text"
              required
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              placeholder="معرّف الدورة (Course UUID)"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            />
            <input
              type="text"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              placeholder="معرّف الاختبار المرتبط (اختياري - Exam UUID)"
              className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
            />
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
                    className="rounded-xl border border-slate-800 bg-[#0b1116] p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">{s.title}</div>
                        <div className="text-xs text-slate-400">
                          {s.course.titleAr} {s.lesson ? `• ${s.lesson.titleAr}` : ""} • الحضور: {s._count.records}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs ${
                          s.isOpen && !expired
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {s.isOpen && !expired ? "مفتوحة" : "مغلقة / منتهية"}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void loadRoster(s.id)}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700"
                      >
                        عرض الكشف
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, "rotate")}
                        className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs text-amber-200 hover:bg-amber-500/30"
                      >
                        تدوير الرمز
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, "extend")}
                        className="rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs text-sky-200 hover:bg-sky-500/30"
                      >
                        تمديد 15 د
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, s.isOpen ? "close" : "open")}
                        className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-500/30"
                      >
                        {s.isOpen ? "إغلاق الجلسة" : "إعادة فتح"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <h2 className="text-lg font-semibold text-white">كشف الطلاب الموثّقين</h2>
            {!selectedId ? (
              <p className="text-sm text-slate-400">اختر جلسة لعرض قائمة الحضور.</p>
            ) : records.length === 0 ? (
              <p className="text-sm text-slate-400">لم يوثّق أي طالب حضوره في هذه الجلسة بعد.</p>
            ) : (
              records.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-[#0b1116] p-3 text-xs space-y-1">
                  <div className="font-semibold text-slate-100">{r.student.name || "طالب"}</div>
                  <div className="text-slate-400">{r.student.email || r.student.id}</div>
                  <div className="text-emerald-300">
                    {new Date(r.verifiedAt).toLocaleTimeString("ar-DZ")} • {r.status}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </main>
  );
}