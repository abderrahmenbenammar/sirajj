"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/lang-context";
import {
  saveAnswer,
  submitAttempt,
  type ExamDetail,
  type SubmitResponse,
  type TakeQuestion,
} from "@/lib/exams-api";
import { CheckCircle2, XCircle, ArrowLeft, ArrowRight, Clock, AlertTriangle } from "lucide-react";
import SirajLoading from "@/components/ui/SirajLoading";

interface ReviewItem {
  questionId: string;
  questionTextAr: string;
  questionTextEn: string;
  selectedOptionId: string;
  isCorrect: boolean;
}

interface GateLockInfo {
  courseId: string;
  requiredLesson: { id: string; titleAr: string; titleEn: string } | null;
  requiredExam: { id: string; titleAr: string; titleEn: string } | null;
}

interface AttendanceTimerInfo {
  sessionId: string;
  title: string;
  expiresAt: string;
  isOpen: boolean;
  serverTime: string;
}

interface SyncedAttendanceTimer extends AttendanceTimerInfo {
  offsetMs: number;
}

function toSyncedTimer(info: AttendanceTimerInfo | null | undefined): SyncedAttendanceTimer | null {
  if (!info || !info.expiresAt) return null;
  const expiresMs = Date.parse(info.expiresAt);
  if (!Number.isFinite(expiresMs) || new Date(expiresMs).getUTCFullYear() >= 2099) {
    return null;
  }
  const serverMs = Date.parse(info.serverTime);
  const offsetMs = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
  return { ...info, offsetMs };
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function AttendanceTimerBar({
  timer,
  embedded,
  answeredCount,
  totalQuestions,
}: {
  timer: SyncedAttendanceTimer;
  embedded: boolean;
  answeredCount?: number;
  totalQuestions?: number;
}) {
  const { t } = useLang();
  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  useEffect(() => {
    const expiresMs = Date.parse(timer.expiresAt);
    if (!Number.isFinite(expiresMs)) return;

    const update = () => {
      setRemainingMs(expiresMs - (Date.now() + timer.offsetMs));
    };

    const initialId = window.setTimeout(update, 0);
    const intervalId = window.setInterval(update, 1000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") update();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(initialId);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [timer.expiresAt, timer.offsetMs]);

  const isClosed = !timer.isOpen;
  const isExpired = remainingMs !== null && remainingMs <= 0;
  const isCritical = !isClosed && !isExpired && remainingMs !== null && remainingMs <= 60_000;
  const isWarning = !isClosed && !isExpired && !isCritical && remainingMs !== null && remainingMs <= 300_000;

  const toneClass =
    isClosed || isExpired || isCritical
      ? "bg-red-50/95 dark:bg-red-950/90 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300"
      : isWarning
        ? "bg-amber-50/95 dark:bg-amber-950/90 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300"
        : "bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300";

  const statusLabel = isClosed
    ? t("تم إغلاق الجلسة الحضورية", "Attendance session closed")
    : isExpired
      ? t("انتهت مهلة الجلسة الحضورية", "Attendance session ended")
      : t("الوقت المتبقي للجلسة الحضورية", "Attendance session time left");

  const showProgress = typeof answeredCount === "number" && typeof totalQuestions === "number";

  return (
    <div
      className={`${showProgress ? (embedded ? "sticky top-[72px] lg:top-[80px] z-20" : "sticky top-[72px] lg:top-[80px] z-30") : ""} mb-[16px] rounded-[14px] border px-[14px] py-[10px] backdrop-blur-md shadow-sm transition-colors ${toneClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px] min-w-0">
        <div className="flex items-center gap-[10px] min-w-0">
          {isClosed || isExpired || isCritical ? (
            <AlertTriangle size={18} className="shrink-0" />
          ) : (
            <Clock size={18} className="shrink-0" />
          )}
          <div className="min-w-0">
            <p aria-live="polite" className="text-[13px] font-semibold leading-snug">{statusLabel}</p>
            {timer.title ? (
              <p className="text-[12px] opacity-80 truncate max-w-[260px] sm:max-w-[420px]">
                {timer.title}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-[10px] shrink-0">
          {showProgress ? (
            <span className="text-[12px] font-medium opacity-85 whitespace-nowrap">
              {t("أجبت", "Answered")}: <span dir="ltr" className="tabular-nums font-semibold">{answeredCount}/{totalQuestions}</span>
            </span>
          ) : null}
          {!isClosed && (
            <span
              role="timer"
              dir="ltr"
              className="inline-flex items-center justify-center rounded-[10px] bg-white/80 dark:bg-gray-900/70 border border-black/10 dark:border-white/15 px-[10px] py-[5px] font-mono text-[16px] font-bold tabular-nums leading-none"
            >
              {remainingMs === null ? "--:--" : formatCountdown(remainingMs)}
            </span>
          )}
        </div>
      </div>

      {(isClosed || isExpired) && showProgress && (
        <p className="mt-[6px] text-[12px] leading-snug opacity-90">
          {t(
            "يمكنك مراجعة إجاباتك وإرسال المحاولة الآن.",
            "You can review your answers and submit your attempt now."
          )}
        </p>
      )}
    </div>
  );
}

type Phase = "loading" | "detail" | "taking" | "result" | "error" | "locked";

// Reusable exam-taking flow (detail -> taking -> result) built on the existing
// exams/attempts APIs. Rendering it inside a lesson page ("embedded") is what
// makes a lesson exam part of the lesson instead of a detached /exams page.
export interface ExamRunnerProps {
  examId: string;
  initialDetail?: ExamDetail | null;
  embedded?: boolean;
  continueHref?: string;
  continueLabel?: { ar: string; en: string };
  onPassed?: () => void;
}

export default function ExamRunner({ examId, initialDetail, embedded = false, continueHref, continueLabel, onPassed }: ExamRunnerProps) {
  const { t, lang } = useLang();
  const [phase, setPhase] = useState<Phase>(initialDetail ? "detail" : "loading");
  const [showAnswerDetails, setShowAnswerDetails] = useState(false);
  const [detail, setDetail] = useState<ExamDetail | null>(initialDetail ?? null);
  const [attendanceTimer, setAttendanceTimer] = useState<SyncedAttendanceTimer | null>(null);
  const [questions, setQuestions] = useState<TakeQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attemptId, setAttemptId] = useState("");
  const [result, setResult] = useState<SubmitResponse | null>(null);
  const [review, setReview] = useState<ReviewItem[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lockInfo, setLockInfo] = useState<GateLockInfo | null>(null);
  const answerSeqRef = useRef<Record<string, number>>({});
  const resultTopRef = useRef<HTMLDivElement | null>(null);
  const prevPhaseRef = useRef<Phase>(phase);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (prev === phase) return;

    const shouldScroll =
      phase === "result" ||
      (prev === "taking" && phase === "detail") ||
      (prev === "result" && phase === "detail") ||
      (prev === "detail" && phase === "taking");

    if (!shouldScroll) return;

    const scrollToTarget = () => {
      try {
        if (embedded) {
          resultTopRef.current?.scrollIntoView({
            behavior: "instant" as ScrollBehavior,
            block: "start",
          });
        } else {
          window.scrollTo({
            top: 0,
            left: 0,
            behavior: "instant" as ScrollBehavior,
          });
        }
      } catch {
        if (embedded) {
          resultTopRef.current?.scrollIntoView(true);
        } else {
          window.scrollTo(0, 0);
        }
      }
    };

    scrollToTarget();
    const rafId = window.requestAnimationFrame(scrollToTarget);
    return () => window.cancelAnimationFrame(rafId);
  }, [phase, embedded]);

  useEffect(() => {
    if (!initialDetail) return;
    const raw = (initialDetail as ExamDetail & { attendanceSession?: AttendanceTimerInfo | null }).attendanceSession;
    if (!raw) return;
    const id = window.setTimeout(() => setAttendanceTimer(toSyncedTimer(raw)), 0);
    return () => window.clearTimeout(id);
  }, [initialDetail]);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/exams/${examId}`, { cache: "no-store" });
      if (res.status === 403) {
        const body = (await res.json().catch(() => null)) as GateLockInfo | null;
        if (body) {
          setLockInfo(body);
          setPhase("locked");
          return;
        }
      }
      if (!res.ok) {
        throw new Error(`exam-detail-${res.status}`);
      }
      const data = (await res.json()) as ExamDetail & { attendanceSession?: AttendanceTimerInfo | null };
      setDetail(data);
      setAttendanceTimer(toSyncedTimer(data.attendanceSession));
      setPhase("detail");
    } catch {
      setError(t("الاختبار غير موجود", "Exam not found"));
      setPhase("error");
    }
  }, [examId, t]);

  useEffect(() => {
    if (initialDetail) return;
    const timeoutId = window.setTimeout(() => void loadDetail(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [initialDetail, loadDetail]);

  const begin = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/exams/${examId}/start`, {
        method: "POST",
        cache: "no-store",
      });
      const started = (await res.json().catch(() => null)) as {
        attempt?: { id: string };
        questions?: TakeQuestion[];
        answers?: Record<string, string>;
        attendanceSession?: AttendanceTimerInfo | null;
        error?: string;
        message?: string;
      } | null;
      if (!res.ok || !started?.attempt) {
        throw new Error(started?.message || started?.error || t("تعذر بدء الاختبار", "Could not start the exam"));
      }
      setAttemptId(started.attempt.id);
      setQuestions(Array.isArray(started.questions) ? started.questions : []);
      setAnswers(started.answers ?? {});
      if (started.attendanceSession !== undefined) {
        setAttendanceTimer(toSyncedTimer(started.attendanceSession));
      }
      setPhase("taking");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر بدء الاختبار", "Could not start the exam"));
    } finally {
      setBusy(false);
    }
  };

  const choose = async (questionId: string, optionId: string) => {
    const previous = answers[questionId];
    setAnswers((prev) => ({ ...prev, [questionId]: optionId }));
    try {
      await saveAnswer(attemptId, questionId, optionId);
    } catch {
      setAnswers((prev) => {
        const next = { ...prev };
        if (previous === undefined) delete next[questionId];
        else next[questionId] = previous;
        return next;
      });
      setError(t("تعذر حفظ الإجابة", "Could not save the answer"));
    }
  };

  const submit = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const submitted = await submitAttempt(attemptId);
      setResult(submitted);
      const reviewResponse = await fetch(`/api/attempts/${attemptId}`);
      if (reviewResponse.ok) {
        const data: { review?: ReviewItem[] } = await reviewResponse.json();
        setReview(Array.isArray(data.review) ? data.review : []);
      }
      setPhase("result");
      if (submitted.passed) onPassed?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر إرسال الاختبار", "Could not submit the exam"));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const retry = () => {
    setResult(null);
    setReview([]);
    setConfirming(false);
    setPhase("detail");
    void loadDetail();
  };

  const pageWrap = embedded ? "space-y-6" : "py-12 sm:py-16";
  const container = embedded ? "" : "max-w-3xl mx-auto px-4 sm:px-6 lg:px-8";
  const card = embedded ? "" : "bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 p-6 sm:p-8";

  if (phase === "loading") {
    return <SirajLoading />;
  }

  if (phase === "error" || !detail) {
    return (
      <div className={embedded ? "py-6 text-center" : "py-20 text-center"}>
        <p className="text-gray-700 dark:text-gray-300 mb-4">{error || t("الاختبار غير موجود", "Exam not found")}</p>
        {!embedded && (
          <Link href="/exams" className="text-emerald-700 dark:text-emerald-400 hover:underline">
            {t("العودة للاختبارات", "Back to exams")}
          </Link>
        )}
      </div>
    );
  }

  if (phase === "result" && result) {
    const answered = Object.keys(answers).length;
    return (
      <div ref={resultTopRef} className={`${pageWrap} scroll-mt-24`}>
        <div className={container}>
          <div className={`${card} ${embedded ? "text-center" : "text-center"}`}>
            {result.passed ? (
              <CheckCircle2 size={embedded ? 44 : 56} className="text-emerald-500 mx-auto mb-4" />
            ) : (
              <XCircle size={embedded ? 44 : 56} className="text-amber-500 mx-auto mb-4" />
            )}
            <h1 className={`${embedded ? "text-xl" : "text-2xl sm:text-3xl"} font-bold text-gray-900 dark:text-white mb-2`}>
              {result.passed ? t("ناجح! أحسنت", "Passed! Well done") : t("لم توفق هذه المرة", "Not passed this time")}
            </h1>
            <p className="text-gray-500 dark:text-gray-400 mb-6">{t(detail.titleAr, detail.titleEn)}</p>
            <div className={`${embedded ? "text-4xl" : "text-5xl"} font-bold text-gray-900 dark:text-white mb-2`}>{result.scorePercentage}%</div>
            <p className="text-base text-gray-500 dark:text-gray-400 mb-8">
              {t("الدرجة", "Score")}: {result.score} / {result.totalPoints} · {t("الصحيحة", "Correct")}: {result.correctCount} ·{" "}
              {t("المحاولة", "Attempt")} {result.attemptNumber} · {t("المتبقي", "Left")}: {result.attemptsLeft}
              {result.alreadySubmitted && ` · ${t("(نتيجة محفوظة مسبقًا)", "(previously saved)")}`}
            </p>
            {!result.passed && (
              <p className="mb-6 text-base font-medium text-amber-700 dark:text-amber-400">
                {result.attemptsLeft > 0
                  ? t("لم تجتز الاختبار. يجب اجتياز الاختبار للمتابعة، ويمكنك المحاولة مرة أخرى.", "You did not pass the exam. You must pass it to continue, and you can try again.")
                  : t("لم تجتز الاختبار، واستنفدت جميع محاولاتك في هذا الاختبار.", "You did not pass the exam and have used all attempts for it.")}
              </p>
            )}
            {result.passed && embedded && (
              <p className="mb-6 text-base font-medium text-emerald-700 dark:text-emerald-400">
                {t("أنت مستعد للانتقال للدرس التالي", "You can continue to the next lesson")}
              </p>
            )}
            {review.length > 0 && (
              <div className="text-start space-y-2 mb-8">
                {review.map((item) => (
                  <div key={item.questionId} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 text-base">
                    {item.isCorrect ? (
                      <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle size={16} className="text-amber-500 shrink-0" />
                    )}
                    <span className="text-gray-700 dark:text-gray-300">{t(item.questionTextAr, item.questionTextEn)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              {result.passed && continueHref ? (
                <Link
                  href={continueHref}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-colors"
                >
                  {continueLabel ? t(continueLabel.ar, continueLabel.en) : t("متابعة", "Continue")}
                  {lang === "ar" ? <ArrowLeft size={18} /> : <ArrowRight size={18} />}
                </Link>
              ) : null}
              {!result.passed && result.attemptsLeft > 0 && (
                <button
                  onClick={retry}
                  className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-colors"
                >
                  {t("المحاولة مرة أخرى", "Try again")}
                </button>
              )}
              <Link
                href="/"
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl transition-colors"
              >
                {t("الصفحة الرئيسية", "Home")}
              </Link>
              <Link href={`/exams/attempts/${attemptId || (result as unknown as { attemptId?: string })?.attemptId || detail?.history?.[0]?.attemptId || ""}/review`} className="px-6 py-3 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 font-semibold rounded-xl border border-gray-200 dark:border-gray-800 hover:border-gray-300 transition-colors">{t("تفاصيل الإجابات", "Answer details")}</Link>
            </div>
            <p className="mt-6 text-base text-gray-500 dark:text-gray-400">{t("عدد الإجابات المحفوظة", "Saved answers")}: {answered}</p>
            {showAnswerDetails && (
    <div data-answer-details-panel className="mt-6 space-y-3 text-right">
      {(() => {
        const resObj = result as unknown as {
          answers?: Array<Record<string, unknown>>;
          details?: Array<Record<string, unknown>>;
        };
        const items = resObj?.answers ?? resObj?.details ?? [];
        return items.map((item, idx) => {
          const qText = String(item.questionText ?? item.prompt ?? "");
          const isCorrect = Boolean(item.isCorrect);
          const userAns = String(item.userAnswer ?? item.selectedAnswer ?? "—");
          const correctAns = typeof item.correctAnswer === "string" ? item.correctAnswer : "";
          const keyVal = typeof item.questionId === "string" ? item.questionId : String(idx);
          return (
            <div
              key={keyVal}
              className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/80 p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {idx + 1}. {qText}
                </p>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${isCorrect ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}
                >
                  {isCorrect ? t("صحيحة", "Correct") : t("خاطئة", "Incorrect")}
                </span>
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {t("إجابتك:", "Your answer:")} <span className="font-medium text-gray-900 dark:text-gray-200">{userAns}</span>
              </div>
              {correctAns ? (
                <div className="text-xs text-emerald-600 dark:text-emerald-400">
                  {t("الإجابة الصحيحة:", "Correct answer:")} <span className="font-semibold">{correctAns}</span>
                </div>
              ) : null}
            </div>
          );
        });
      })()}
    </div>
  )}
          </div>
        </div>
      </div>
    );
  }

  if (phase === "taking") {
    const answeredCount = Object.keys(answers).length;
    return (
      <div className={pageWrap}>
        <div className={container}>
          <h1 className={`${embedded ? "text-xl" : "text-2xl sm:text-3xl"} font-bold text-gray-900 dark:text-white mb-2`}>
            {t(detail.titleAr, detail.titleEn)}
          </h1>
          {attendanceTimer ? (
            <AttendanceTimerBar
              timer={attendanceTimer}
              embedded={embedded}
              answeredCount={answeredCount}
              totalQuestions={questions.length}
            />
          ) : (
            <p className="text-base text-gray-500 dark:text-gray-400 mb-8">
              {t("أجبت عن", "Answered")} {answeredCount} / {questions.length}
            </p>
          )}
          {error && <p className="mb-4 text-base text-red-600 dark:text-red-400">{error}</p>}
          <div className="space-y-6">
            {questions.map((question, index) => (
              <div key={question.id} className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 p-6">
                <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">
                  {index + 1}. {t(question.questionTextAr, question.questionTextEn)}
                  <span className="ms-2 text-base font-normal text-emerald-700 dark:text-emerald-400">
                    ({question.points} {t("نقطة", "pt")})
                  </span>
                </h2>
                <div className="space-y-2">
                  {question.options.map((option) => (
                    <label
                      key={option.id}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                        answers[question.id] === option.id
                          ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30"
                          : "border-gray-200 dark:border-gray-800 hover:border-gray-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name={question.id}
                        checked={answers[question.id] === option.id}
                        onChange={() => choose(question.id, option.id)}
                        className="accent-emerald-600"
                      />
                      <span className="text-base text-gray-700 dark:text-gray-300">{t(option.optionTextAr, option.optionTextEn)}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={submit}
            disabled={busy}
            className="mt-8 w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold rounded-xl transition-colors"
          >
            {confirming ? t("تأكيد الإرسال؟ اضغط مجددًا", "Confirm submit? Press again") : t("إرسال الاختبار", "Submit exam")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={pageWrap}>
      <div className={container}>
        {!embedded && (
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 mb-6">
            <Link href="/exams" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
              {t("الاختبارات", "Exams")}
            </Link>
            <span>/</span>
            <span className="text-gray-900 dark:text-white">{t(detail.titleAr, detail.titleEn)}</span>
          </div>
        )}
        <div className={card}>
          {!embedded && (
            <p className="text-sm text-emerald-700 dark:text-emerald-400 mb-2">{t(detail.courseTitleAr, detail.courseTitleEn)}</p>
          )}
          <h1 className={`${embedded ? "text-lg" : "text-2xl sm:text-3xl"} font-bold text-gray-900 dark:text-white mb-4`}>
            {t(detail.titleAr, detail.titleEn)}
          </h1>
          {attendanceTimer && (
            <AttendanceTimerBar timer={attendanceTimer} embedded={embedded} />
          )}
          <div className="flex flex-wrap gap-4 text-sm text-gray-500 dark:text-gray-400 mb-6">
            <span>{t("الأسئلة", "Questions")}: {detail.questionCount}</span>
            <span>{t("العلامة الكاملة", "Total mark")}: {detail.totalPoints}</span>
            <span>{t("النجاح من", "Pass at")}: {detail.passingScorePercentage}%</span>
            <span>{t("المحاولات المستخدمة", "Used")}: {detail.attemptsUsed} / {detail.maxAttempts}</span>
            {detail.lastResult && (
              <span>
                {t("آخر نتيجة", "Last")}: {detail.lastResult.scorePercentage}% (
                {detail.lastResult.passed ? t("ناجح", "Passed") : t("راسب", "Failed")})
              </span>
            )}
          </div>
          {error && <p className="mb-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
          {detail.lastResult?.passed ? (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
              {t("لقد اجتزت هذا الاختبار.", "You have passed this exam.")}
            </p>
          ) : !detail.available ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("هذا الاختبار غير متاح حاليًا", "This exam is currently unavailable")}</p>
          ) : detail.attemptsLeft <= 0 && !detail.inProgressAttemptId ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("استنفدت جميع محاولاتك في هذا الاختبار", "You have used all attempts for this exam")}</p>
          ) : (
            <button
              onClick={begin}
              disabled={busy}
              className="inline-flex items-center gap-2 px-8 py-3.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold rounded-xl transition-all duration-200 shadow-lg shadow-emerald-500/20"
            >
              {detail.inProgressAttemptId ? t("متابعة المحاولة", "Resume attempt") : t("ابدأ الاختبار", "Start exam")}
              {lang === "ar" ? <ArrowLeft size={18} /> : <ArrowRight size={18} />}
            </button>
          )}
          {detail.history.length > 0 && (
            <>
              <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-800">
                <h2 className="font-bold text-gray-900 dark:text-white mb-3">{t("محاولاتك", "Your attempts")}</h2>
                <div className="space-y-2">
                  {detail.history.map((item) => (
                    <div key={item.attemptId} className="flex items-center justify-between gap-3 text-base p-3 rounded-xl bg-gray-50 dark:bg-gray-800/50">
                      <span className="text-gray-600 dark:text-gray-400">
                        {t("محاولة", "Attempt")} {item.attemptNumber} · {item.score} / {detail.totalPoints}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className={item.passed ? "text-emerald-600 font-medium" : "text-amber-600 font-medium"}>
                          {item.scorePercentage}% · {item.passed ? t("ناجح", "Passed") : t("راسب", "Failed")}
                        </span>
                        <Link href={`/exams/attempts/${item.attemptId}/review`} className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
                          {t("تفاصيل الإجابات", "Details")}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/"
                  className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl transition-colors"
                >
                  {t("الصفحة الرئيسية", "Home")}
                </Link>
                {detail.history[0]?.attemptId ? (
                  <Link
                    href={`/exams/attempts/${detail.history[0]?.attemptId}/review`}
                    className="px-6 py-3 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 font-semibold rounded-xl border border-gray-200 dark:border-gray-800 hover:border-gray-300 transition-colors"
                  >
                    {t("تفاصيل الإجابات", "Answer details")}
                  </Link>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
