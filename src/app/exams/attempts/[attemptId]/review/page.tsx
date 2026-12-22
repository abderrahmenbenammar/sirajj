"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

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

export default function AttemptReviewPage() {
  const params = useParams<{ attemptId: string }>();
  const attemptId = params?.attemptId ?? "";
  const [data, setData] = useState<ReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/70 p-5 space-y-2">
            <div className="text-lg font-bold text-gray-900 dark:text-white">{data.examTitleAr}</div>
            <div className="flex flex-wrap gap-4 text-sm text-gray-600 dark:text-gray-300">
              <span>المحاولة: {data.attemptNumber}</span>
              <span>الدرجة: {data.score} / {data.totalPoints}</span>
              <span>النسبة: {data.scorePercentage}%</span>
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
                  <span className="font-semibold">{council.title}</span>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-4 text-xs text-gray-600 dark:text-gray-300">
                {council.createdAt ? (
                  <span>تاريخ المجلس: {new Date(council.createdAt).toLocaleDateString("ar-DZ")}</span>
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