"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Download, Loader2, Mail } from "lucide-react";

interface ReviewRow {
  questionId?: string;
  questionOrder?: number;
  questionTextAr?: string;
  questionTextEn?: string;
  selectedText?: string | null;
  correctText?: string | null;
  isCorrect?: boolean;
  pointsEarned?: number;
  maxPoints?: number;
}

interface CouncilInfo {
  id?: string;
  title?: string;
  transcriptText?: string | null;
  isOpen?: boolean;
  expiresAt?: string;
  createdAt?: string;
}

interface ReviewPayload {
  attemptId: string;
  examId: string;
  examTitleAr: string;
  examTitleEn?: string;
  council?: CouncilInfo | null;
  attemptNumber: number;
  score: number;
  totalPoints: number;
  scorePercentage: number;
  passed: boolean;
  submittedAt?: string;
  review: ReviewRow[];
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

function formatCouncilDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const pick = (t: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === t)?.value ?? "";
  return `${pick("year")}/${pick("month")}/${pick("day")}`;
}

export default function AttemptReviewPage() {
  const params = useParams<{ attemptId: string }>();
  const attemptId = params?.attemptId ?? "";
  const [data, setData] = useState<ReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const [emailInput, setEmailInput] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!attemptId) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/exams/attempts/${encodeURIComponent(attemptId)}/review`, {
          credentials: "include",
        });
        if (!res.ok) {
          throw new Error(res.status === 401 ? "يجب تسجيل الدخول لعرض التفاصيل." : "تعذر تحميل تفاصيل المحاولة.");
        }
        const json = (await res.json()) as ReviewPayload;
        if (active) setData(json);
      } catch (e: unknown) {
        if (active) setError(e instanceof Error ? e.message : "حدث خطأ غير متوقع.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [attemptId]);

  async function handleDownloadPdf() {
    if (!attemptId || pdfLoading) return;
    setPdfLoading(true);
    setPdfError("");
    try {
      const res = await fetch(`/api/exams/attempts/${encodeURIComponent(attemptId)}/pdf`, {
        credentials: "include",
      });
      if (!res.ok) {
        let msg = "تعذر تنزيل ملف PDF.";
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) msg = errJson.error;
        } catch {
          // keep fallback message
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeTitle = (data?.examTitleAr ?? "تفاصيل-إجابات-الاختبار")
        .replace(/[\\/:*?"<>|\r\n]+/g, " ")
        .replace(/\s+/g, "-")
        .trim()
        .slice(0, 60);
      a.download = `${safeTitle || "تفاصيل-إجابات-الاختبار"}-محاولة-${data?.attemptNumber ?? 1}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: unknown) {
      setPdfError(e instanceof Error ? e.message : "تعذر تنزيل ملف PDF.");
    } finally {
      setPdfLoading(false);
    }
  }

  async function handleSendEmail(e: FormEvent) {
    e.preventDefault();
    if (!attemptId || emailLoading) return;
    const trimmed = emailInput.trim();
    if (!trimmed) {
      setEmailStatus({ type: "err", text: "يرجى إدخال بريد إلكتروني صحيح." });
      return;
    }
    setEmailLoading(true);
    setEmailStatus(null);
    try {
      const res = await fetch(`/api/exams/attempts/${encodeURIComponent(attemptId)}/email`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; sentTo?: string };
      if (!res.ok) {
        throw new Error(json.error || "تعذر إرسال الإجابات إلى البريد الإلكتروني.");
      }
      setEmailStatus({
        type: "ok",
        text: `تم إرسال تفاصيل الإجابات مع ملف PDF إلى ${json.sentTo ?? trimmed}.`,
      });
    } catch (err: unknown) {
      setEmailStatus({
        type: "err",
        text: err instanceof Error ? err.message : "تعذر إرسال البريد الإلكتروني.",
      });
    } finally {
      setEmailLoading(false);
    }
  }

  const council = data?.council ?? null;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-right">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">تفاصيل إجابات الاختبار</h1>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            الصفحة الرئيسية
          </Link>
          {data?.examId ? (
            <Link
              href={`/exams/${data.examId}`}
              className="rounded-xl border border-gray-200 dark:border-gray-800 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200"
            >
              العودة للاختبار
            </Link>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-800 p-6 text-center text-sm text-gray-500">
          جاري تحميل التفاصيل المحفوظة...
        </div>
      ) : error || !data ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-400">
          {error || "لا توجد بيانات لهذه المحاولة."}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                disabled={pdfLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                <span>{pdfLoading ? "جاري تجهيز ملف PDF..." : "تنزيل PDF"}</span>
              </button>

              <form onSubmit={(e) => void handleSendEmail(e)} className="flex flex-1 min-w-[260px] flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="example@email.com"
                  aria-label="البريد الإلكتروني لاستلام تفاصيل الإجابات"
                  className="flex-1 min-w-[180px] rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3.5 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-500 outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={emailLoading}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {emailLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  <span>{emailLoading ? "جاري الإرسال..." : "إرسال إلى البريد"}</span>
                </button>
              </form>
            </div>

            {pdfError ? (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{pdfError}</span>
              </div>
            ) : null}

            {emailStatus ? (
              <div className="space-y-2">
                <div
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                    emailStatus.type === "ok"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                  }`}
                >
                  {emailStatus.type === "ok" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{emailStatus.text}</span>
                </div>
                {emailStatus.type === "ok" ? (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3 py-2 text-xs leading-relaxed text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-950/20 dark:text-emerald-300">
                    <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      أُرسلت الرسالة بنجاح. إن لم تظهر في بريدك الوارد، يُرجى مراجعة مجلد{" "}
                      <span className="font-semibold">
                        الرسائل غير المرغوب فيها (<bdi dir="ltr">Spam</bdi>)
                      </span>{" "}
                      وتمييزها بـ «ليست رسالة غير مرغوب فيها».
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/70 p-5 space-y-2">
            <div className="text-lg font-bold text-gray-900 dark:text-white">{data.examTitleAr}</div>
            <div className="flex flex-wrap gap-4 text-sm text-gray-600 dark:text-gray-300">
              <span>المحاولة: {data.attemptNumber}</span>
              <span>الدرجة: <bdi dir="ltr">{data.score} / {data.totalPoints}</bdi></span>
              <span>النسبة: <bdi dir="ltr">{data.scorePercentage}%</bdi></span>
              <span className={data.passed ? "text-emerald-500 font-semibold" : "text-amber-500 font-semibold"}>
                {data.passed ? "ناجح" : "راسب"}
              </span>
            </div>
          </section>

          {council ? (
            <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5 space-y-2">
              <div className="text-sm font-bold text-emerald-400">معلومات المجلس</div>
              {council.title ? (
                <div className="text-sm text-gray-900 dark:text-gray-100">
                  <span className="text-gray-500 dark:text-gray-400">عنوان المجلس: </span>
                  <span className="font-semibold">{renderWithLtrDates(council.title)}</span>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-4 text-xs text-gray-600 dark:text-gray-300">
                {council.createdAt ? (
                  <span>
                    تاريخ المجلس: <bdi dir="ltr">{formatCouncilDate(council.createdAt)}</bdi>
                  </span>
                ) : null}
                <span>الحالة: {council.isOpen ? "مفتوح" : "مغلق"}</span>
              </div>
              {council.transcriptText ? (
                <div className="pt-1 space-y-1">
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">نص / تفاصيل المجلس:</div>
                  <p className="text-xs leading-relaxed text-gray-700 dark:text-gray-200 whitespace-pre-line">
                    {council.transcriptText}
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="space-y-3">
            {data.review.map((row, idx) => (
              <article
                key={row.questionId ?? idx}
                className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {idx + 1}. {row.questionTextAr ?? ""}
                  </h2>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      row.isCorrect ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {row.isCorrect ? "صحيحة" : "خاطئة"}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  إجابتك: <span className="text-gray-900 dark:text-gray-200 font-medium">{row.selectedText || "—"}</span>
                </p>
                {row.correctText ? (
                  <p className="text-xs text-emerald-500">
                    الإجابة الصحيحة: <span className="font-semibold">{row.correctText}</span>
                  </p>
                ) : null}
              </article>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}