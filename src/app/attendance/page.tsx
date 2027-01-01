"use client";

import { Suspense, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type VerifyResponse = {
  verified: boolean;
  session: {
    id: string;
    title: string;
    courseId: string;
    lessonId: string | null;
    expiresAt: string;
  };
  record: {
    id: string;
    status: string;
    verifiedAt: string;
  };
  exam: {
    id: string;
    titleAr: string;
  } | null;
};

function AttendancePortalContent({
  initialSessionId,
  initialCode,
}: {
  initialSessionId: string;
  initialCode: string;
}) {
  const [code, setCode] = useState(initialCode);
  const [showCode, setShowCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResponse | null>(null);

  const callbackUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (initialSessionId) params.set("session", initialSessionId);
    const trimmed = code.trim().toUpperCase().slice(0, 12);
    if (trimmed) params.set("code", trimmed);
    const qs = params.toString();
    return qs ? `/attendance?${qs}` : "/attendance";
  }, [initialSessionId, code]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setResult(null);

    const normalized = code.trim().toUpperCase();
    if (normalized.length < 4) {
      setError("أدخل رمز الجلسة الحضوري المكون من 4 إلى 8 أحرف أو أرقام.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/attendance/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(initialSessionId ? { sessionId: initialSessionId } : {}),
          code: normalized,
        }),
      });

      const data = (await res.json()) as VerifyResponse & {
        error?: string;
        messageAr?: string;
      };

      if (res.status === 401) {
        setError("يجب تسجيل الدخول بحسابك في سراج أولًا لتأكيد الحضور.");
        return;
      }

      if (!res.ok || !data.verified) {
        setError(data.messageAr || "تعذّر التحقق من رمز الحضور. راجع الأستاذ.");
        return;
      }

      setResult(data);
    } catch {
      setError("حدث خطأ في الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main dir="rtl" className="min-h-screen bg-[#0b1116] text-slate-100 px-4 py-14">
      <div className="mx-auto max-w-xl rounded-2xl border border-emerald-500/20 bg-[#111922] p-7 shadow-2xl">
        <div className="mb-6 border-b border-slate-800 pb-4">
          <span className="inline-block rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            بوابة الحضور والاختبار المباشر
          </span>
          <h1 className="mt-3 text-2xl font-bold text-white">
            تأكيد حضور الدرس الحضوري
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            هذه الصفحة مخصصة للطلاب الحاضرين في المجلس؛ يُربط التحقق بحسابك وتُفتح بعدها أسئلة الدرس مباشرة.
          </p>
        </div>

        {initialSessionId ? (
          <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
            {initialCode
              ? "تم تعبئة رمز الجلسة من الرابط تلقائيًا — اضغط «تأكيد الحضور وفتح الاختبار»."
              : "تم فتح رابط جلسة محددة — أدخل رمز الحضور لتوثيق حضورك فيها."}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="attendance-code"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              رمز الجلسة الحضوري
            </label>
            <div className="relative">
              <input
                id="attendance-code"
                type={showCode ? "text" : "password"}
                dir="ltr"
                autoComplete="off"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="******"
                className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-12 py-3 text-center font-mono text-xl tracking-[0.35em] text-emerald-300 outline-none transition focus:border-emerald-400 placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setShowCode((prev) => !prev)}
                aria-label={showCode ? "إخفاء الرمز" : "إظهار الرمز"}
                title={showCode ? "إخفاء الرمز" : "إظهار الرمز"}
                className="absolute inset-y-0 left-3 flex items-center text-slate-400 transition hover:text-emerald-300"
              >
                {showCode ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "جاري التحقق من الجلسة..." : "تأكيد الحضور وفتح الاختبار"}
          </button>

          {initialSessionId ? (
            <div className="text-center">
              <Link
                href="/attendance"
                className="text-xs text-slate-400 underline underline-offset-4 hover:text-emerald-300"
              >
                إدخال رمز لجلسة أخرى
              </Link>
            </div>
          ) : null}
        </form>

        {error ? (
          <div className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
            <div className="mt-2">
              <Link
                href={`/auth/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                className="text-xs font-medium text-rose-100 underline underline-offset-4"
              >
                الانتقال إلى تسجيل الدخول
              </Link>
            </div>
          </div>
        ) : null}

        {result?.verified ? (
          <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-3">
            <div className="text-sm font-bold text-emerald-300">
              تم توثيق حضورك بنجاح
            </div>
            <div className="text-sm text-slate-200">
              الجلسة: <span className="font-semibold">{result.session.title}</span>
            </div>
            <div className="text-xs text-slate-400">
              وقت التوثيق: <bdi dir="ltr">{new Date(result.record.verifiedAt).toLocaleString("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</bdi>
            </div>

            <div className="pt-2 flex flex-wrap gap-3">
              {result.exam ? (
                <Link
                  href={`/exams/${result.exam.id}`}
                  className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  دخول اختبار الدرس: {result.exam.titleAr}
                </Link>
              ) : (
                <Link
                  href={`/courses/${result.session.courseId}`}
                  className="inline-flex items-center justify-center rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
                >
                  العودة إلى الدورة
                </Link>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}

function AttendancePortalRouter() {
  const searchParams = useSearchParams();
  const rawSession = (searchParams.get("session") ?? "").trim();
  const initialSessionId = UUID_RE.test(rawSession) ? rawSession : "";
  const initialCode = (searchParams.get("code") ?? "")
    .trim()
    .toUpperCase()
    .slice(0, 12);

  return (
    <AttendancePortalContent
      key={`${initialSessionId}|${initialCode}`}
      initialSessionId={initialSessionId}
      initialCode={initialCode}
    />
  );
}

export default function AttendancePage() {
  return (
    <Suspense
      fallback={
        <main dir="rtl" className="min-h-screen bg-[#0b1116] text-slate-300 px-4 py-14 text-center text-sm">
          جاري تحميل بوابة الحضور...
        </main>
      }
    >
      <AttendancePortalRouter />
    </Suspense>
  );
}
