import { prisma } from "@/lib/prisma";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReviewRow {
  questionId: string;
  questionOrder: number;
  questionTextAr: string;
  questionTextEn: string;
  selectedText: string | null;
  correctText: string | null;
  isCorrect: boolean;
  pointsEarned: number;
  maxPoints: number;
}

export interface CouncilInfo {
  id: string;
  title: string;
  transcriptText: string | null;
  isOpen: boolean;
  expiresAt: string;
  createdAt: string;
  courseId: string | null;
  lessonId: string | null;
  standaloneExamId: string | null;
}

export interface AttemptReviewPayload {
  attemptId: string;
  examId: string;
  examTitleAr: string;
  examTitleEn: string;
  council: CouncilInfo | null;
  attemptNumber: number;
  score: number;
  totalPoints: number;
  scorePercentage: number;
  passed: boolean;
  submittedAt: string;
  review: ReviewRow[];
}

export type LoadAttemptReviewResult =
  | { ok: true; data: AttemptReviewPayload }
  | { ok: false; status: 403 | 404; error: string };

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getDateParts(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
  };
}

export function formatDisplayDate(iso: string | null | undefined): string {
  const p = getDateParts(iso);
  if (!p) return "";
  return `${p.year}/${p.month}/${p.day}`;
}

export function formatDisplayDateTime(iso: string | null | undefined): string {
  const p = getDateParts(iso);
  if (!p) return "";
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

export function wrapLtrDatesHtml(text: string): string {
  return escapeHtml(text).replace(
    /(\d{4}[-/]\d{2}[-/]\d{2})/g,
    '<bdi dir="ltr">$1</bdi>'
  );
}

export function buildPdfFilenames(data: AttemptReviewPayload): {
  asciiName: string;
  utf8Name: string;
} {
  const shortId = data.attemptId.slice(0, 8);
  const safeTitle = data.examTitleAr
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, "-")
    .trim()
    .slice(0, 60);
  return {
    asciiName: `siraj-exam-attempt-${data.attemptNumber}-${shortId}.pdf`,
    utf8Name: `${safeTitle || "تفاصيل-إجابات-الاختبار"}-محاولة-${data.attemptNumber}.pdf`,
  };
}

export async function loadAttemptReview(
  attemptId: string,
  userId: string,
  isAdmin: boolean
): Promise<LoadAttemptReviewResult> {
  if (!UUID_RE.test(attemptId)) {
    return { ok: false, status: 404, error: "Not found" };
  }

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: {
        select: {
          id: true,
          titleAr: true,
          titleEn: true,
          passingScorePercentage: true,
          attendanceSessionId: true,
          attendanceSession: {
            select: {
              id: true,
              title: true,
              transcriptText: true,
              isOpen: true,
              expiresAt: true,
              createdAt: true,
              courseId: true,
              lessonId: true,
              standaloneExamId: true,
            },
          },
          questions: {
            orderBy: { orderIndex: "asc" },
            select: {
              id: true,
              points: true,
            },
          },
        },
      },
      answers: {
        include: {
          question: {
            include: {
              options: true,
            },
          },
          selectedOption: true,
        },
      },
    },
  });

  if (!attempt) {
    return { ok: false, status: 404, error: "Not found" };
  }

  if (attempt.studentId !== userId && !isAdmin) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  let rawCouncil = attempt.exam?.attendanceSession ?? null;
  if (!rawCouncil && attempt.examId) {
    rawCouncil = await prisma.attendanceSession.findFirst({
      where: { standaloneExamId: attempt.examId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        transcriptText: true,
        isOpen: true,
        expiresAt: true,
        createdAt: true,
        courseId: true,
        lessonId: true,
        standaloneExamId: true,
      },
    });
  }

  const council: CouncilInfo | null = rawCouncil
    ? {
        id: rawCouncil.id,
        title: rawCouncil.title,
        transcriptText: rawCouncil.transcriptText,
        isOpen: rawCouncil.isOpen,
        expiresAt: rawCouncil.expiresAt.toISOString(),
        createdAt: rawCouncil.createdAt.toISOString(),
        courseId: rawCouncil.courseId,
        lessonId: rawCouncil.lessonId,
        standaloneExamId: rawCouncil.standaloneExamId,
      }
    : null;

  const totalPoints =
    attempt.exam?.questions?.reduce((acc, q) => acc + (q.points ?? 0), 0) ?? 0;

  const sortedAnswers = [...attempt.answers].sort(
    (a, b) => (a.question?.orderIndex ?? 0) - (b.question?.orderIndex ?? 0)
  );

  const review: ReviewRow[] = sortedAnswers.map((ans) => {
    const correctOpt = ans.question?.options?.find((o) => o.isCorrect);
    return {
      questionId: ans.questionId,
      questionOrder: ans.question?.orderIndex ?? 0,
      questionTextAr: ans.question?.questionTextAr ?? "",
      questionTextEn: ans.question?.questionTextEn ?? "",
      selectedText: ans.selectedOption?.optionTextAr ?? null,
      correctText: correctOpt?.optionTextAr ?? null,
      isCorrect: ans.isCorrect,
      pointsEarned: ans.isCorrect ? (ans.question?.points ?? 1) : 0,
      maxPoints: ans.question?.points ?? 1,
    };
  });

  const scoreNum = Number(attempt.score ?? 0);
  const pctNum = Number(attempt.scorePercentage ?? 0);
  const passed = pctNum >= (attempt.exam?.passingScorePercentage ?? 60);

  return {
    ok: true,
    data: {
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitleAr: attempt.exam?.titleAr ?? "",
      examTitleEn: attempt.exam?.titleEn ?? "",
      council,
      attemptNumber: attempt.attemptNumber,
      score: scoreNum,
      totalPoints,
      scorePercentage: pctNum,
      passed,
      submittedAt: (attempt.submittedAt ?? attempt.createdAt).toISOString(),
      review,
    },
  };
}

export function buildAttemptReviewHtml(
  data: AttemptReviewPayload,
  embeddedFontsCss: string,
  studentName?: string | null
): string {
  const councilDate = formatDisplayDate(data.council?.createdAt);
  const submittedLabel = formatDisplayDateTime(data.submittedAt);
  const safeStudent = (studentName ?? "").trim();

  const councilSection = data.council
    ? `
      <section class="council-card">
        <div class="council-heading">معلومات المجلس</div>
        ${
          data.council.title
            ? `<div class="council-title"><span class="muted-label">عنوان المجلس: </span><strong>${wrapLtrDatesHtml(data.council.title)}</strong></div>`
            : ""
        }
        <div class="council-meta">
          ${councilDate ? `<span>تاريخ المجلس: <bdi dir="ltr">${escapeHtml(councilDate)}</bdi></span>` : ""}
          <span>الحالة: ${data.council.isOpen ? "مفتوح" : "مغلق"}</span>
        </div>
        ${
          data.council.transcriptText
            ? `<div class="transcript-wrap">
                <div class="transcript-label">نص / تفاصيل المجلس:</div>
                <div class="transcript-body">${escapeHtml(data.council.transcriptText)}</div>
              </div>`
            : ""
        }
      </section>
    `
    : "";

  const questionsHtml = data.review
    .map((row, idx) => {
      const badgeClass = row.isCorrect ? "badge-correct" : "badge-wrong";
      const badgeText = row.isCorrect ? "صحيحة" : "خاطئة";
      return `
        <article class="q-card">
          <div class="q-head">
            <h2 class="q-title"><span dir="ltr">${idx + 1}.</span> ${escapeHtml(row.questionTextAr)}</h2>
            <div class="q-badges">
              <span class="q-points" dir="ltr">${row.pointsEarned} / ${row.maxPoints}</span>
              <span class="badge ${badgeClass}">${badgeText}</span>
            </div>
          </div>
          <div class="q-row">
            <span class="muted-label">إجابتك: </span>
            <span class="user-answer">${escapeHtml(row.selectedText || "—")}</span>
          </div>
          ${
            row.correctText
              ? `<div class="q-row correct-row">
                  <span>الإجابة الصحيحة: </span>
                  <strong>${escapeHtml(row.correctText)}</strong>
                </div>`
              : ""
          }
        </article>
      `;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(data.examTitleAr || "تفاصيل إجابات الاختبار")}</title>
  <style>
    ${embeddedFontsCss}
    @page {
      size: A4 portrait;
      margin: 12mm;
      background-color: #030712;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background-color: #030712;
      color: #f3f4f6;
      font-family: "sirajDigits", "SirajNotoNaskh", sans-serif;
      direction: rtl;
      text-align: right;
      font-size: 12px;
      line-height: 1.85;
    }
    .page-wrap {
      width: 100%;
    }
    .top-bar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 18px;
      padding-bottom: 12px;
      border-bottom: 1px solid #1f2937;
    }
    .top-title {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      color: #ffffff;
      line-height: 1.4;
    }
    .brand-tag {
      font-size: 11px;
      color: #34d399;
      font-weight: 700;
      margin-top: 2px;
    }
    .top-meta {
      text-align: left;
      font-size: 10.5px;
      color: #9ca3af;
      line-height: 1.7;
    }
    .top-meta strong {
      color: #e5e7eb;
    }
    .summary-card {
      background-color: #111827;
      border: 1px solid #1f2937;
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .exam-title {
      font-size: 16.5px;
      font-weight: 700;
      color: #ffffff;
      margin-bottom: 8px;
      line-height: 1.5;
    }
    .summary-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 18px;
      font-size: 12.5px;
      color: #d1d5db;
    }
    .status-pass {
      color: #34d399;
      font-weight: 700;
    }
    .status-fail {
      color: #f59e0b;
      font-weight: 700;
    }
    .council-card {
      background-color: rgba(16, 185, 129, 0.06);
      border: 1px solid rgba(16, 185, 129, 0.30);
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 16px;
    }
    .council-heading {
      font-size: 13px;
      font-weight: 700;
      color: #34d399;
      margin-bottom: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .council-title {
      font-size: 12.5px;
      color: #f3f4f6;
      margin-bottom: 6px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .council-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 18px;
      font-size: 11px;
      color: #d1d5db;
      margin-bottom: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .transcript-wrap {
      padding-top: 6px;
      border-top: 1px solid rgba(16, 185, 129, 0.16);
    }
    .transcript-label {
      font-size: 11px;
      font-weight: 700;
      color: #9ca3af;
      margin-bottom: 5px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .transcript-body {
      font-size: 11px;
      line-height: 2.05;
      color: #e5e7eb;
      white-space: pre-line;
      word-break: break-word;
    }
    .section-label {
      font-size: 13px;
      font-weight: 700;
      color: #e5e7eb;
      margin: 14px 0 10px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .q-card {
      background-color: #111827;
      border: 1px solid #1f2937;
      border-radius: 14px;
      padding: 13px 16px;
      margin-bottom: 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .q-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 8px;
    }
    .q-title {
      margin: 0;
      font-size: 12.5px;
      font-weight: 700;
      color: #f3f4f6;
      line-height: 1.75;
      flex: 1;
    }
    .q-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .q-points {
      font-size: 10px;
      color: #9ca3af;
      background-color: #1f2937;
      border-radius: 999px;
      padding: 2px 8px;
      line-height: 1.6;
    }
    .badge {
      font-size: 10.5px;
      font-weight: 700;
      border-radius: 999px;
      padding: 2px 10px;
      line-height: 1.6;
      white-space: nowrap;
    }
    .badge-correct {
      background-color: rgba(16, 185, 129, 0.16);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.30);
    }
    .badge-wrong {
      background-color: rgba(244, 63, 94, 0.16);
      color: #fb7185;
      border: 1px solid rgba(244, 63, 94, 0.30);
    }
    .q-row {
      font-size: 11.5px;
      line-height: 1.75;
      margin-top: 3px;
    }
    .muted-label {
      color: #9ca3af;
    }
    .user-answer {
      color: #f3f4f6;
      font-weight: 700;
    }
    .correct-row {
      color: #34d399;
    }
    .doc-footer {
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px solid #1f2937;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #6b7280;
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    <header class="top-bar">
      <div>
        <h1 class="top-title">تفاصيل إجابات الاختبار</h1>
        <div class="brand-tag">منصة سراج التعليمية</div>
      </div>
      <div class="top-meta">
        ${safeStudent ? `<div>الطالب: <strong>${escapeHtml(safeStudent)}</strong></div>` : ""}
        ${submittedLabel ? `<div>تاريخ الإرسال: <bdi dir="ltr">${escapeHtml(submittedLabel)}</bdi></div>` : ""}
        <div>رقم المحاولة: <bdi dir="ltr">#${escapeHtml(data.attemptId.slice(0, 8))}</bdi></div>
      </div>
    </header>

    <section class="summary-card">
      <div class="exam-title">${escapeHtml(data.examTitleAr)}</div>
      <div class="summary-meta">
        <span>المحاولة: <bdi dir="ltr">${data.attemptNumber}</bdi></span>
        <span>الدرجة: <bdi dir="ltr">${data.score} / ${data.totalPoints}</bdi></span>
        <span>النسبة: <bdi dir="ltr">${data.scorePercentage}%</bdi></span>
        <span class="${data.passed ? "status-pass" : "status-fail"}">${data.passed ? "ناجح" : "راسب"}</span>
      </div>
    </section>

    ${councilSection}

    <div class="section-label">مراجعة الأسئلة والإجابات (${data.review.length})</div>
    ${questionsHtml}

    <footer class="doc-footer">
      <span>منصة سراج — وثيقة مراجعة الاختبار</span>
      <span dir="ltr">${escapeHtml(submittedLabel)}</span>
    </footer>
  </div>
</body>
</html>`;
}

export function buildAttemptReviewEmailHtml(
  data: AttemptReviewPayload,
  brandUrl = "https://www.syraj.me"
): string {
  const cleanBrandUrl = (brandUrl || "https://www.syraj.me").trim().replace(/\/+$/, "");
  const safeBrandUrl = escapeHtml(cleanBrandUrl);
  const safeLogoUrl = escapeHtml(`${cleanBrandUrl}/siraj-logo.png`);
  const safeHost = escapeHtml(cleanBrandUrl.replace(/^https?:\/\//i, ""));
  const councilDate = formatDisplayDate(data.council?.createdAt);
  const rowsHtml = data.review
    .map(
      (row, idx) => `
      <div style="background:#111827;border:1px solid #1f2937;border-radius:12px;padding:12px 14px;margin-bottom:10px;">
        <div style="font-size:14px;font-weight:700;color:#f3f4f6;margin-bottom:6px;">
          ${idx + 1}. ${escapeHtml(row.questionTextAr)}
          <span style="display:inline-block;margin-right:8px;padding:2px 8px;border-radius:999px;font-size:11px;background:${row.isCorrect ? "rgba(16,185,129,0.16)" : "rgba(244,63,94,0.16)"};color:${row.isCorrect ? "#34d399" : "#fb7185"};">
            ${row.isCorrect ? "صحيحة" : "خاطئة"}
          </span>
        </div>
        <div style="font-size:12px;color:#9ca3af;">إجابتك: <span style="color:#f3f4f6;font-weight:600;">${escapeHtml(row.selectedText || "—")}</span></div>
        ${
          row.correctText
            ? `<div style="font-size:12px;color:#34d399;margin-top:2px;">الإجابة الصحيحة: <strong>${escapeHtml(row.correctText)}</strong></div>`
            : ""
        }
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>تفاصيل إجابات الاختبار — منصة سراج التعليمية</title></head>
<body style="margin:0;padding:20px;background-color:#030712;color:#f3f4f6;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;text-align:right;">
  <div style="max-width:680px;margin:0 auto;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:18px;background:#111827;border:1px solid #1f2937;border-bottom:3px solid #10b981;border-radius:14px;overflow:hidden;">
      <tr>
        <td style="padding:14px 18px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td width="50" valign="middle" align="center" style="width:50px;height:50px;background-color:#ffffff;border-radius:10px;padding:3px;">
                <img src="${safeLogoUrl}" alt="منصة سراج التعليمية" width="44" height="44" style="display:block;width:44px;height:44px;object-fit:contain;border:0;" />
              </td>
              <td width="12" style="width:12px;font-size:0;line-height:0;">&nbsp;</td>
              <td valign="middle" style="text-align:right;">
                <div style="font-size:17px;font-weight:700;color:#ffffff;line-height:1.3;">منصة سراج التعليمية</div>
                <div style="font-size:12px;color:#34d399;margin-top:2px;" dir="ltr"><a href="${safeBrandUrl}" target="_blank" rel="noopener noreferrer" style="color:#34d399;text-decoration:none;"><span style="color:#34d399;text-decoration:none;">${safeHost}</span></a></div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    <h1 style="margin:0 0 6px;font-size:20px;color:#ffffff;">تفاصيل إجابات الاختبار</h1>
    <p style="margin:0 0 18px;font-size:13px;color:#34d399;">منصة سراج التعليمية — تجد نسخة PDF الكاملة المطابقة لصفحة المنصة مرفقة بهذه الرسالة.</p>
    <div style="background:#111827;border:1px solid #1f2937;border-radius:14px;padding:16px;margin-bottom:14px;">
      <div style="font-size:17px;font-weight:700;color:#ffffff;margin-bottom:8px;">${escapeHtml(data.examTitleAr)}</div>
      <div style="font-size:13px;color:#d1d5db;line-height:1.9;">
        المحاولة: <strong dir="ltr">${data.attemptNumber}</strong> &nbsp;•&nbsp;
        الدرجة: <strong dir="ltr">${data.score} / ${data.totalPoints}</strong> &nbsp;•&nbsp;
        النسبة: <strong dir="ltr">${data.scorePercentage}%</strong> &nbsp;•&nbsp;
        <strong style="color:${data.passed ? "#34d399" : "#f59e0b"};">${data.passed ? "ناجح" : "راسب"}</strong>
      </div>
    </div>
    ${
      data.council
        ? `<div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.28);border-radius:14px;padding:14px 16px;margin-bottom:16px;">
            <div style="font-size:13px;font-weight:700;color:#34d399;margin-bottom:4px;">معلومات المجلس</div>
            <div style="font-size:13px;color:#f3f4f6;">${wrapLtrDatesHtml(data.council.title)}</div>
            ${councilDate ? `<div style="font-size:12px;color:#9ca3af;margin-top:4px;">تاريخ المجلس: <span dir="ltr">${escapeHtml(councilDate)}</span></div>` : ""}
          </div>`
        : ""
    }
    ${rowsHtml}
    <div style="margin-top:18px;padding-top:14px;border-top:1px solid #1f2937;text-align:right;font-size:12px;color:#9ca3af;line-height:1.6;">
      <a href="${safeBrandUrl}" style="color:#34d399;text-decoration:none;font-weight:600;">منصة سراج التعليمية</a>
      &nbsp;•&nbsp;
      <a href="${safeBrandUrl}" target="_blank" rel="noopener noreferrer" style="color:#9ca3af;text-decoration:none;"><span dir="ltr" style="color:#9ca3af;text-decoration:none;">${safeHost}</span></a>
    </div>
  </div>
</body>
</html>`;
}