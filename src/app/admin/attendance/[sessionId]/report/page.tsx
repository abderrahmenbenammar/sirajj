"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";

type ReportOption = { id: string; optionTextAr: string; isCorrect: boolean };
type ReportQuestion = {
  id: string;
  orderIndex: number;
  questionTextAr: string;
  points: number;
  options: ReportOption[];
};
type ReportAnswer = {
  id: string;
  questionId: string;
  selectedOptionId: string;
  selectedOptionTextAr: string;
  isCorrect: boolean;
};
type ReportRecord = {
  id: string;
  studentId: string;
  fullName: string | null;
  email: string | null;
  status: string;
  method: string;
  verifiedAt: string;
  latestAttempt: {
    id: string;
    attemptNumber: number;
    score: number;
    scorePercentage: number;
    status: string;
    startedAt: string;
    submittedAt: string | null;
    answers: ReportAnswer[];
  } | null;
};
type ReportPayload = {
  session: {
    id: string;
    title: string;
    courseTitleAr: string;
    createdAt: string;
    expiresAt: string;
    isOpen: boolean;
    standaloneExamId: string | null;
  };
  exam: {
    id: string;
    titleAr: string;
    passingScorePercentage: number;
    maxAttempts: number;
    totalPoints: number;
    questions: ReportQuestion[];
  } | null;
  records: ReportRecord[];
};

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? "").replace(/\r?\n/g, " ");
  return `"${s.replace(/"/g, '""')}"`;
}

function formatReportDateTime(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const pick = (t: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === t)?.value ?? "";
  return `${pick("year")}/${pick("month")}/${pick("day")} ${pick("hour")}:${pick("minute")}`;
}

function renderWithLtrDates(text: string): ReactNode[] {
  const parts = text.split(/(\d{4}[-/]\d{2}[-/]\d{2})/g);
  return parts.map((part, i) =>
    /^\d{4}[-/]\d{2}[-/]\d{2}$/.test(part) ? (
      <bdi key={i} dir="ltr">
        {part}
      </bdi>
    ) : (
      part
    )
  );
}

export default function AttendanceSessionReportPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params?.sessionId ?? "";

  const [data, setData] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [excelLoading, setExcelLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [draftCorrections, setDraftCorrections] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "attempted" | "missing">("all");

  const loadReport = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/attendance/sessions/${sessionId}/report`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as ReportPayload & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "تعذر تحميل كشف الحضور.");
        return;
      }
      setData(json);
      const initialMap: Record<string, boolean> = {};
      for (const r of json.records) {
        for (const a of r.latestAttempt?.answers ?? []) {
          initialMap[a.id] = a.isCorrect;
        }
      }
      setDraftCorrections(initialMap);
    } catch {
      setError("حدث خطأ أثناء الاتصال بالخادم.");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadReport(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadReport]);

  async function handleSaveStudentAnswers(record: ReportRecord) {
    const attempt = record.latestAttempt;
    if (!attempt) return;
    setSavingId(record.id);
    setNotice(null);
    setError(null);
    try {
      const updates = attempt.answers.map((a) => ({
        answerId: a.id,
        isCorrect: draftCorrections[a.id] ?? a.isCorrect,
      }));
      const res = await fetch(`/api/admin/attendance/sessions/${sessionId}/report`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId: attempt.id, updates }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "تعذر حفظ الإجابات.");
      }
      setNotice(`تم حفظ تصحيح إجابات الطالب: ${record.fullName ?? record.email ?? record.studentId}`);
      await loadReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ التعديلات.");
    } finally {
      setSavingId(null);
    }
  }

  function exportCsv() {
    if (!data) return;
    const questions = data.exam?.questions ?? [];
    const header = [
      "اسم الطالب",
      "البريد الإلكتروني",
      "حالة الحضور",
      "طريقة التحقق",
      "وقت الحضور",
      "الدرجة",
      "العلامة الكاملة",
      "النسبة المئوية",
      ...questions.flatMap((q, i) => [
        `س${i + 1}: ${q.questionTextAr}`,
        `حالة س${i + 1}`,
      ]),
    ];

    const rows = filteredRecords.map((r) => {
      const answersMap = new Map(
        (r.latestAttempt?.answers ?? []).map((a) => [a.questionId, a])
      );
      return [
        r.fullName ?? "",
        r.email ?? "",
        r.status === "verified" ? "حضور مؤكد" : r.status,
        r.method,
        formatReportDateTime(r.verifiedAt),
        r.latestAttempt ? r.latestAttempt.score : "لم يؤد الاختبار",
        data.exam ? data.exam.totalPoints : "",
        r.latestAttempt ? `${r.latestAttempt.scorePercentage}%` : "",
        ...questions.flatMap((q) => {
          const ans = answersMap.get(q.id);
          if (!ans) return ["—", "لم يجب"];
          const isOk = draftCorrections[ans.id] ?? ans.isCorrect;
          return [ans.selectedOptionTextAr, isOk ? "صحيحة" : "خاطئة"];
        }),
      ];
    });

    const csv =
      "\uFEFF" +
      [header, ...rows].map((row) => row.map(escapeCsvCell).join(";")).join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-report-${data.session.id.slice(0, 8)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportExcel() {
    if (!data || !sessionId || excelLoading) return;
    setExcelLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (filterMode !== "all") qs.set("filter", filterMode);
      if (searchQuery.trim()) qs.set("q", searchQuery.trim());
      const query = qs.toString();
      const res = await fetch(
        `/api/admin/attendance/sessions/${encodeURIComponent(sessionId)}/excel${query ? `?${query}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "تعذر إنشاء ملف Excel.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeTitle = data.session.title
        .replace(/[\\/:*?"<>|\r\n]+/g, " ")
        .replace(/\s+/g, "-")
        .trim()
        .slice(0, 60);
      a.download = `كشف-الحضور-${safeTitle || data.session.id.slice(0, 8)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إنشاء ملف Excel.");
    } finally {
      setExcelLoading(false);
    }
  }

  function exportJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-report-${data.session.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function exportPdf() {
    if (!data || !sessionId || pdfLoading) return;
    setPdfLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (filterMode !== "all") qs.set("filter", filterMode);
      if (searchQuery.trim()) qs.set("q", searchQuery.trim());
      const query = qs.toString();
      const res = await fetch(
        `/api/admin/attendance/sessions/${encodeURIComponent(sessionId)}/pdf${query ? `?${query}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "تعذر إنشاء ملف PDF.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeTitle = data.session.title
        .replace(/[\\/:*?"<>|\r\n]+/g, " ")
        .replace(/\s+/g, "-")
        .trim()
        .slice(0, 60);
      a.download = `كشف-الحضور-${safeTitle || data.session.id.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إنشاء ملف PDF.");
    } finally {
      setPdfLoading(false);
    }
  }

  const attemptedRecords = data ? data.records.filter((r) => Boolean(r.latestAttempt)) : [];
  const avgPercentage =
    attemptedRecords.length > 0
      ? Math.round(
          (attemptedRecords.reduce((acc, r) => acc + (r.latestAttempt?.scorePercentage ?? 0), 0) /
            attemptedRecords.length) *
            100
        ) / 100
      : 0;

  const filteredRecords = (data?.records ?? []).filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      (r.fullName ?? "").toLowerCase().includes(q) ||
      (r.email ?? "").toLowerCase().includes(q);
    if (!matchesQuery) return false;
    if (filterMode === "attempted") return Boolean(r.latestAttempt);
    if (filterMode === "missing") return !r.latestAttempt;
    return true;
  });

  return (
    <div dir="rtl" className="min-h-screen bg-[#070b10] text-slate-100 p-6 md:p-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex min-w-0-wrap items-center justify-between gap-4 print:hidden">
          <Link
            href="/admin/attendance"
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            ← العودة لإدارة الحضور
          </Link>
          <div className="flex flex min-w-0-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void exportExcel()}
              disabled={!data || excelLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
            >
              {excelLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              <span>{excelLoading ? "جاري التصدير..." : "تصدير Excel"}</span>
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={!data}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
            >
              تصدير CSV
            </button>
            <button
              type="button"
              onClick={exportJson}
              disabled={!data}
              className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
            >
              تصدير JSON
            </button>
            <button
              type="button"
              onClick={() => void exportPdf()}
              disabled={!data || pdfLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              {pdfLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span dir="ltr">{pdfLoading ? "..." : "PDF"}</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-800 bg-[#111922] p-8 text-center text-sm text-slate-400">
            جاري تحميل تفاصيل كشف الحضور...
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
            {error}
          </div>
        ) : data ? (
          <>
            <div className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-2">
              <div className="text-xs font-semibold text-emerald-400">
                {data.session.courseTitleAr}
              </div>
              <h1 className="text-2xl font-bold text-white">
                كشف الحضور التفصيلي: {renderWithLtrDates(data.session.title)}
              </h1>
              <div className="flex flex min-w-0-wrap gap-4 text-xs text-slate-400">
                <span>عدد الحاضرين: {data.records.length}</span>
                {data.exam ? (
                  <>
                    <span>الاختبار: {data.exam.titleAr}</span>
                    <span>عدد الأسئلة: {data.exam.questions.length}</span>
                    <span>العلامة الكاملة: {data.exam.totalPoints}</span>
                  </>
                ) : (
                  <span>لا يوجد اختبار مرتبط بهذه الجلسة</span>
                )}
              </div>
            </div>

            {notice ? (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200 print:hidden">
                {notice}
              </div>
            ) : null}
            <div className="grid grid-cols-2 sm:grid min-w-0-cols-4 gap-3">
              <div className="rounded-xl border border-slate-800 bg-[#111922] p-4">
                <div className="text-[11px] text-slate-400">الحضور المؤكد</div>
                <div className="mt-1 text-lg font-bold text-emerald-300 tabular-nums">{data.records.length}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#111922] p-4">
                <div className="text-[11px] text-slate-400">أدّوا الاختبار</div>
                <div className="mt-1 text-lg font-bold text-sky-300 tabular-nums">{attemptedRecords.length}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#111922] p-4">
                <div className="text-[11px] text-slate-400">لم يؤدّوا بعد</div>
                <div className="mt-1 text-lg font-bold text-amber-300 tabular-nums">{data.records.length - attemptedRecords.length}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#111922] p-4">
                <div className="text-[11px] text-slate-400">متوسط الدرجات</div>
                <div className="mt-1 text-lg font-bold text-white tabular-nums">{avgPercentage}%</div>
              </div>
            </div>

            <div className="flex flex min-w-0-wrap items-center justify-between gap-3 print:hidden">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم الطالب أو البريد..."
                className="w-full sm:w-72 rounded-xl border border-slate-700 bg-[#111922] px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterMode("all")}
                  className={`rounded-xl px-3 py-1.5 font-semibold ${filterMode === "all" ? "bg-emerald-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("attempted")}
                  className={`rounded-xl px-3 py-1.5 font-semibold ${filterMode === "attempted" ? "bg-emerald-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}`}
                >
                  أدّوا الاختبار
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("missing")}
                  className={`rounded-xl px-3 py-1.5 font-semibold ${filterMode === "missing" ? "bg-emerald-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}`}
                >
                  لم يؤدّوا
                </button>
              </div>
            </div>

            {data.records.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#111922] p-8 text-center text-sm text-slate-400">
                لم يوثّق أي طالب حضوره في هذه الجلسة بعد.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredRecords.map((r) => {
                  const attempt = r.latestAttempt;
                  const answersMap = new Map(
                    (attempt?.answers ?? []).map((a) => [a.questionId, a])
                  );
                  return (
                    <div
                      key={r.id}
                      className="rounded-2xl border border-slate-800 bg-[#111922] p-5 space-y-4"
                    >
                      <div className="flex flex min-w-0-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                        <div>
                          <div className="text-base font-bold text-white">
                            {r.fullName ?? r.email ?? r.studentId}
                          </div>
                          <div className="text-xs text-slate-400">
                            {r.email ?? ""} • <bdi dir="ltr">{new Date(r.verifiedAt).toLocaleString("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</bdi> • طريقة التحقق: {r.method}
                          </div>
                        </div>
                        <div className="flex flex min-w-0-wrap items-center gap-2">
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                            حضور مؤكد ({r.status})
                          </span>
                          {attempt ? (
                            <>
                              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-200">
                                الدرجة: {attempt.score} / {data.exam?.totalPoints ?? 0} ({attempt.scorePercentage}%)
                              </span>
                              <button
                                type="button"
                                disabled={savingId === r.id}
                                onClick={() => void handleSaveStudentAnswers(r)}
                                className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 print:hidden"
                              >
                                {savingId === r.id ? "جاري الحفظ..." : "حفظ الإجابات"}
                              </button>
                            </>
                          ) : (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-200">
                              لم يؤد الاختبار بعد
                            </span>
                          )}
                        </div>
                      </div>

                      {data.exam && attempt ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-right text-xs">
                            <thead>
                              <tr className="border-b border-slate-800 text-slate-400">
                                <th className="py-2 pl-3">#</th>
                                <th className="py-2 pl-3">السؤال</th>
                                <th className="py-2 pl-3">إجابة الطالب</th>
                                <th className="py-2 pl-3">الإجابة الصحيحة</th>
                                <th className="py-2">التصحيح</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {data.exam.questions.map((q, idx) => {
                                const ans = answersMap.get(q.id);
                                const correctOpt = q.options.find((o) => o.isCorrect);
                                const isOk = ans ? (draftCorrections[ans.id] ?? ans.isCorrect) : false;
                                return (
                                  <tr key={q.id}>
                                    <td className="py-2.5 pl-3 text-slate-400">{idx + 1}</td>
                                    <td className="py-2.5 pl-3 text-slate-100">{q.questionTextAr}</td>
                                    <td className="py-2.5 pl-3 text-slate-200">
                                      {ans ? ans.selectedOptionTextAr : "لم يجب"}
                                    </td>
                                    <td className="py-2.5 pl-3 text-emerald-300">
                                      {correctOpt?.optionTextAr ?? "—"}
                                    </td>
                                    <td className="py-2.5">
                                      {ans ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setDraftCorrections((prev) => ({
                                              ...prev,
                                              [ans.id]: !(prev[ans.id] ?? ans.isCorrect),
                                            }))
                                          }
                                          className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                                            isOk
                                              ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                              : "border border-rose-500/40 bg-rose-500/15 text-rose-300"
                                          }`}
                                        >
                                          {isOk ? "صحيحة ✓" : "خاطئة ✗"}
                                        </button>
                                      ) : (
                                        <span className="text-slate-500">—</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}