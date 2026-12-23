import { prisma } from "@/lib/prisma";
import { escapeHtml, formatDisplayDateTime, wrapLtrDatesHtml } from "@/lib/exam-review";

export type AttendanceFilterMode = "all" | "attempted" | "missing";

export interface AttendanceReportOption {
  id: string;
  optionTextAr: string;
  isCorrect: boolean;
}

export interface AttendanceReportQuestion {
  id: string;
  orderIndex: number;
  questionTextAr: string;
  points: number;
  options: AttendanceReportOption[];
}

export interface AttendanceReportAnswer {
  id: string;
  questionId: string;
  selectedOptionId: string;
  selectedOptionTextAr: string;
  isCorrect: boolean;
}

export interface AttendanceReportRecord {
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
    answers: AttendanceReportAnswer[];
  } | null;
}

export interface AttendanceReportPayload {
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
    questions: AttendanceReportQuestion[];
  } | null;
  records: AttendanceReportRecord[];
}

export async function loadAttendanceReport(
  sessionId: string
): Promise<AttendanceReportPayload | null> {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: {
      course: { select: { id: true, titleAr: true } },
      records: {
        orderBy: { verifiedAt: "asc" },
        include: {
          student: { select: { id: true, fullName: true, email: true } },
        },
      },
    },
  });

  if (!session) return null;

  let exam: {
    id: string;
    titleAr: string;
    passingScorePercentage: number;
    maxAttempts: number;
    questions: AttendanceReportQuestion[];
  } | null = null;

  let attempts: Array<{
    id: string;
    studentId: string;
    attemptNumber: number;
    score: unknown;
    scorePercentage: unknown;
    status: string;
    startedAt: Date;
    submittedAt: Date | null;
    answers: Array<{
      id: string;
      questionId: string;
      selectedOptionId: string;
      isCorrect: boolean;
      selectedOption: { id: string; optionTextAr: string; isCorrect: boolean };
    }>;
  }> = [];

  if (session.standaloneExamId) {
    const foundExam = await prisma.exam.findUnique({
      where: { id: session.standaloneExamId },
      select: {
        id: true,
        titleAr: true,
        passingScorePercentage: true,
        maxAttempts: true,
        questions: {
          orderBy: { orderIndex: "asc" },
          select: {
            id: true,
            orderIndex: true,
            questionTextAr: true,
            points: true,
            options: {
              select: { id: true, optionTextAr: true, isCorrect: true },
            },
          },
        },
      },
    });

    if (foundExam) {
      exam = foundExam;
      attempts = await prisma.examAttempt.findMany({
        where: { examId: foundExam.id },
        orderBy: [{ studentId: "asc" }, { attemptNumber: "desc" }],
        include: {
          answers: {
            include: {
              selectedOption: {
                select: { id: true, optionTextAr: true, isCorrect: true },
              },
            },
          },
        },
      });
    }
  }

  const totalPoints = exam
    ? exam.questions.reduce((acc, q) => acc + (q.points || 1), 0)
    : 0;

  return {
    session: {
      id: session.id,
      title: session.title,
      courseTitleAr: session.course.titleAr,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      isOpen: session.isOpen,
      standaloneExamId: session.standaloneExamId,
    },
    exam: exam
      ? {
          id: exam.id,
          titleAr: exam.titleAr,
          passingScorePercentage: exam.passingScorePercentage,
          maxAttempts: exam.maxAttempts,
          totalPoints,
          questions: exam.questions,
        }
      : null,
    records: session.records.map((r) => {
      const studentAttempts = attempts.filter((a) => a.studentId === r.studentId);
      const latestAttempt = studentAttempts[0] ?? null;
      return {
        id: r.id,
        studentId: r.studentId,
        fullName: r.student.fullName,
        email: r.student.email,
        status: r.status,
        method: r.method,
        verifiedAt: r.verifiedAt.toISOString(),
        latestAttempt: latestAttempt
          ? {
              id: latestAttempt.id,
              attemptNumber: latestAttempt.attemptNumber,
              score: Number(latestAttempt.score),
              scorePercentage: Number(latestAttempt.scorePercentage),
              status: latestAttempt.status,
              startedAt: latestAttempt.startedAt.toISOString(),
              submittedAt: latestAttempt.submittedAt
                ? latestAttempt.submittedAt.toISOString()
                : null,
              answers: latestAttempt.answers.map((a) => ({
                id: a.id,
                questionId: a.questionId,
                selectedOptionId: a.selectedOptionId,
                selectedOptionTextAr: a.selectedOption.optionTextAr,
                isCorrect: a.isCorrect,
              })),
            }
          : null,
      };
    }),
  };
}

export function filterAttendanceRecords(
  records: AttendanceReportRecord[],
  filterMode: AttendanceFilterMode,
  searchQuery: string
): AttendanceReportRecord[] {
  const q = searchQuery.trim().toLowerCase();
  return records.filter((r) => {
    const matchesQuery =
      !q ||
      (r.fullName ?? "").toLowerCase().includes(q) ||
      (r.email ?? "").toLowerCase().includes(q);
    if (!matchesQuery) return false;
    if (filterMode === "attempted") return Boolean(r.latestAttempt);
    if (filterMode === "missing") return !r.latestAttempt;
    return true;
  });
}

export function buildAttendanceReportPdfFilenames(
  data: AttendanceReportPayload
): { asciiName: string; utf8Name: string } {
  const shortId = data.session.id.slice(0, 8);
  const safeTitle = data.session.title
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, "-")
    .trim()
    .slice(0, 60);
  return {
    asciiName: `attendance-report-${shortId}.pdf`,
    utf8Name: `كشف-الحضور-${safeTitle || shortId}.pdf`,
  };
}

const CHECK_ICON =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1.5px;margin-right:3px;"><polyline points="20 6 9 17 4 12"/></svg>';
const CROSS_ICON =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1.5px;margin-right:3px;"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

export function buildAttendanceReportHtml(
  data: AttendanceReportPayload,
  embeddedFontsCss: string,
  options?: { filterMode?: AttendanceFilterMode; searchQuery?: string }
): string {
  const filterMode: AttendanceFilterMode = options?.filterMode ?? "all";
  const searchQuery = (options?.searchQuery ?? "").trim();

  const attemptedRecords = data.records.filter((r) => Boolean(r.latestAttempt));
  const missingCount = data.records.length - attemptedRecords.length;
  const avgPercentage =
    attemptedRecords.length > 0
      ? Math.round(
          (attemptedRecords.reduce(
            (acc, r) => acc + (r.latestAttempt?.scorePercentage ?? 0),
            0
          ) /
            attemptedRecords.length) *
            100
        ) / 100
      : 0;

  const visibleRecords = filterAttendanceRecords(data.records, filterMode, searchQuery);
  const exportedAt = formatDisplayDateTime(new Date().toISOString());
  const keepCardTogether = (data.exam?.questions.length ?? 0) <= 10;

  const filterLabels: string[] = [];
  if (filterMode === "attempted") filterLabels.push("التصفية: أدّوا الاختبار");
  if (filterMode === "missing") filterLabels.push("التصفية: لم يؤدّوا بعد");
  if (searchQuery) filterLabels.push(`البحث: ${searchQuery}`);

  const recordsHtml =
    visibleRecords.length === 0
      ? `<div class="empty-card">${
          data.records.length === 0
            ? "لم يوثّق أي طالب حضوره في هذه الجلسة بعد."
            : "لا توجد سجلات مطابقة لمعايير التصفية الحالية."
        }</div>`
      : visibleRecords
          .map((r) => {
            const attempt = r.latestAttempt;
            const answersMap = new Map(
              (attempt?.answers ?? []).map((a) => [a.questionId, a])
            );
            const verifiedLabel = formatDisplayDateTime(r.verifiedAt);

            const examTableHtml =
              data.exam && attempt
                ? `<table class="ans-table">
                    <colgroup>
                      <col style="width: 34px;" />
                      <col style="width: 35%;" />
                      <col style="width: 24%;" />
                      <col style="width: 24%;" />
                      <col style="width: 96px;" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>السؤال</th>
                        <th>إجابة الطالب</th>
                        <th>الإجابة الصحيحة</th>
                        <th style="text-align:center;">التصحيح</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${data.exam.questions
                        .map((q, idx) => {
                          const ans = answersMap.get(q.id);
                          const correctOpt = q.options.find((o) => o.isCorrect);
                          const isOk = ans ? ans.isCorrect : false;
                          const badge = ans
                            ? isOk
                              ? `<span class="badge badge-ok">صحيحة${CHECK_ICON}</span>`
                              : `<span class="badge badge-bad">خاطئة${CROSS_ICON}</span>`
                            : `<span class="muted">—</span>`;
                          return `<tr>
                            <td class="muted">${idx + 1}</td>
                            <td class="q-text">${escapeHtml(q.questionTextAr)}</td>
                            <td class="ans-user">${escapeHtml(ans ? ans.selectedOptionTextAr : "لم يجب")}</td>
                            <td class="ans-correct">${escapeHtml(correctOpt?.optionTextAr ?? "—")}</td>
                            <td style="text-align:center;">${badge}</td>
                          </tr>`;
                        })
                        .join("\n")}
                    </tbody>
                  </table>`
                : "";

            return `<section class="student-card${keepCardTogether ? " keep-together" : ""}">
              <div class="student-head">
                <div class="student-id">
                  <div class="student-name">${escapeHtml(r.fullName ?? r.email ?? r.studentId)}</div>
                  <div class="student-meta">
                    ${r.email ? `<bdi dir="ltr">${escapeHtml(r.email)}</bdi><span> • </span>` : ""}
                    <bdi dir="ltr">${escapeHtml(verifiedLabel)}</bdi>
                    <span> • طريقة التحقق: ${escapeHtml(r.method)}</span>
                  </div>
                </div>
                <div class="student-pills">
                  <span class="pill pill-emerald">حضور مؤكد (<bdi dir="ltr">${escapeHtml(r.status)}</bdi>)</span>
                  ${
                    attempt
                      ? `<span class="pill pill-sky">الدرجة: <bdi dir="ltr">${attempt.score} / ${data.exam?.totalPoints ?? 0} (${attempt.scorePercentage}%)</bdi></span>`
                      : `<span class="pill pill-amber">لم يؤد الاختبار بعد</span>`
                  }
                </div>
              </div>
              ${examTableHtml}
            </section>`;
          })
          .join("\n");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(`كشف الحضور التفصيلي: ${data.session.title}`)}</title>
  <style>
    ${embeddedFontsCss}
    @page {
      size: A4 landscape;
      margin: 10mm;
      background-color: #070b10;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background-color: #070b10;
      color: #f1f5f9;
      font-family: "sirajDigits", "SirajNotoNaskh", sans-serif;
      direction: rtl;
      text-align: right;
      font-size: 11.5px;
      line-height: 1.75;
    }
    .wrap {
      width: 100%;
    }
    .top-brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 8px;
      border-bottom: 1px solid #1e293b;
    }
    .brand-title {
      font-size: 15px;
      font-weight: 700;
      color: #ffffff;
    }
    .brand-sub {
      font-size: 10px;
      color: #34d399;
      font-weight: 700;
      margin-right: 10px;
    }
    .top-date {
      font-size: 10px;
      color: #94a3b8;
    }
    .hero-card {
      background-color: #111922;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .course-tag {
      font-size: 11px;
      font-weight: 700;
      color: #34d399;
      margin-bottom: 4px;
    }
    .hero-title {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
      color: #ffffff;
      line-height: 1.45;
    }
    .hero-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 18px;
      font-size: 11px;
      color: #94a3b8;
    }
    .filter-note {
      margin-top: 8px;
      display: inline-block;
      font-size: 10px;
      color: #7dd3fc;
      background-color: rgba(14, 165, 233, 0.10);
      border: 1px solid rgba(14, 165, 233, 0.28);
      border-radius: 999px;
      padding: 2px 10px;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .stat-card {
      background-color: #111922;
      border: 1px solid #1e293b;
      border-radius: 12px;
      padding: 12px 15px;
    }
    .stat-label {
      font-size: 10.5px;
      color: #94a3b8;
    }
    .stat-value {
      margin-top: 2px;
      font-size: 19px;
      font-weight: 700;
      line-height: 1.3;
    }
    .c-emerald { color: #6ee7b7; }
    .c-sky { color: #7dd3fc; }
    .c-amber { color: #fcd34d; }
    .c-white { color: #ffffff; }
    .empty-card {
      background-color: #111922;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 24px;
      text-align: center;
      font-size: 12px;
      color: #94a3b8;
    }
    .student-card {
      background-color: #111922;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 15px 18px;
      margin-bottom: 12px;
    }
    .keep-together {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .student-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid #1e293b;
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }
    .student-name {
      font-size: 14px;
      font-weight: 700;
      color: #ffffff;
      line-height: 1.45;
    }
    .student-meta {
      font-size: 10px;
      color: #94a3b8;
      margin-top: 2px;
    }
    .student-pills {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      flex-shrink: 0;
    }
    .pill {
      display: inline-block;
      border-radius: 999px;
      padding: 3px 11px;
      font-size: 10px;
      font-weight: 700;
      white-space: nowrap;
      line-height: 1.5;
    }
    .pill-emerald {
      border: 1px solid rgba(16, 185, 129, 0.35);
      background-color: rgba(16, 185, 129, 0.12);
      color: #6ee7b7;
    }
    .pill-sky {
      border: 1px solid rgba(14, 165, 233, 0.35);
      background-color: rgba(14, 165, 233, 0.12);
      color: #bae6fd;
    }
    .pill-amber {
      border: 1px solid rgba(245, 158, 11, 0.35);
      background-color: rgba(245, 158, 11, 0.12);
      color: #fde68a;
    }
    .ans-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 10px;
      font-size: 10.5px;
    }
    .ans-table thead {
      display: table-header-group;
    }
    .ans-table th {
      text-align: right;
      padding: 7px 6px 7px 10px;
      color: #94a3b8;
      font-weight: 700;
      border-bottom: 1px solid #1e293b;
      word-break: break-word;
    }
    .ans-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .ans-table td {
      padding: 8px 6px 8px 10px;
      border-bottom: 1px solid rgba(30, 41, 59, 0.7);
      vertical-align: top;
      word-break: break-word;
      line-height: 1.7;
    }
    .ans-table tbody tr:last-child td {
      border-bottom: none;
    }
    .muted { color: #64748b; }
    .q-text { color: #f1f5f9; }
    .ans-user { color: #e2e8f0; }
    .ans-correct { color: #6ee7b7; }
    .badge {
      display: inline-block;
      border-radius: 999px;
      padding: 2px 9px;
      font-size: 9.5px;
      font-weight: 700;
      white-space: nowrap;
      line-height: 1.6;
    }
    .badge-ok {
      border: 1px solid rgba(16, 185, 129, 0.42);
      background-color: rgba(16, 185, 129, 0.16);
      color: #6ee7b7;
    }
    .badge-bad {
      border: 1px solid rgba(244, 63, 94, 0.42);
      background-color: rgba(244, 63, 94, 0.16);
      color: #fda4af;
    }
    .doc-footer {
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px solid #1e293b;
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="top-brand">
      <div>
        <span class="brand-title">تقرير الحضور</span>
        <span class="brand-sub">منصة سراج التعليمية</span>
      </div>
      <div class="top-date">
        تاريخ التصدير: <bdi dir="ltr">${escapeHtml(exportedAt)}</bdi>
      </div>
    </header>

    <section class="hero-card">
      <div class="course-tag">${escapeHtml(data.session.courseTitleAr)}</div>
      <h1 class="hero-title">كشف الحضور التفصيلي: ${wrapLtrDatesHtml(data.session.title)}</h1>
      <div class="hero-meta">
        <span>عدد الحاضرين: <bdi dir="ltr">${data.records.length}</bdi></span>
        ${
          data.exam
            ? `<span>الاختبار: ${escapeHtml(data.exam.titleAr)}</span>
               <span>عدد الأسئلة: <bdi dir="ltr">${data.exam.questions.length}</bdi></span>
               <span>العلامة الكاملة: <bdi dir="ltr">${data.exam.totalPoints}</bdi></span>`
            : `<span>لا يوجد اختبار مرتبط بهذه الجلسة</span>`
        }
      </div>
      ${
        filterLabels.length > 0
          ? `<div class="filter-note">${escapeHtml(filterLabels.join(" • "))} — السجلات المعروضة: <bdi dir="ltr">${visibleRecords.length}</bdi></div>`
          : ""
      }
    </section>

    <section class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">الحضور المؤكد</div>
        <div class="stat-value c-emerald" dir="ltr">${data.records.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">أدّوا الاختبار</div>
        <div class="stat-value c-sky" dir="ltr">${attemptedRecords.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">لم يؤدّوا بعد</div>
        <div class="stat-value c-amber" dir="ltr">${missingCount}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">متوسط الدرجات</div>
        <div class="stat-value c-white" dir="ltr">${avgPercentage}%</div>
      </div>
    </section>

    ${recordsHtml}

    <footer class="doc-footer">
      <span>منصة سراج — كشف الحضور التفصيلي (<bdi dir="ltr">#${escapeHtml(data.session.id.slice(0, 8))}</bdi>)</span>
      <span dir="ltr">${escapeHtml(exportedAt)}</span>
    </footer>
  </div>
</body>
</html>`;
}