import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { consumeApiRateLimit } from "@/lib/api-rate-limit";
import { getEmailBrandUrl, getMailer, resolveMailFrom } from "@/lib/auth-mail";
import {
  buildAttemptReviewEmailHtml,
  buildPdfFilenames,
  loadAttemptReview,
} from "@/lib/exam-review";
import { renderAttemptReviewPdf } from "@/lib/exam-review-pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;

export async function POST(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "يجب تسجيل الدخول أولًا." }, { status: 401 });
    }

    const rate = await consumeApiRateLimit({
      userId,
      route: "exam_attempt_email",
      limit: 10,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "تم بلوغ الحد الأقصى للإرسال مؤقتًا. يرجى المحاولة لاحقًا." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    let rawBody: { email?: unknown };
    try {
      rawBody = (await req.json()) as { email?: unknown };
    } catch {
      return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
    }

    const email = typeof rawBody.email === "string" ? rawBody.email.trim() : "";
    if (!email || email.length > 254 || /[\r\n]/.test(email) || !EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "يرجى إدخال بريد إلكتروني صحيح." }, { status: 400 });
    }

    const from = resolveMailFrom();
    if (
      !process.env.SMTP_HOST ||
      !process.env.SMTP_USER ||
      !process.env.SMTP_PASSWORD ||
      !from
    ) {
      return NextResponse.json(
        { error: "خدمة البريد الإلكتروني غير مفعلة حاليًا على الخادم." },
        { status: 503 }
      );
    }

    const { attemptId } = await context.params;
    const role = String((session.user as { role?: string } | undefined)?.role || "").toUpperCase();
    const result = await loadAttemptReview(attemptId, userId, role === "ADMIN");

    if (!result.ok) {
      return NextResponse.json(
        { error: result.status === 403 ? "غير مصرح لك بإرسال هذه المحاولة." : "المحاولة غير موجودة." },
        { status: result.status }
      );
    }

    const pdfBuffer = await renderAttemptReviewPdf(result.data, session.user?.name ?? null);
    const { utf8Name } = buildPdfFilenames(result.data);
    const subject = `تفاصيل إجابات اختبار: ${result.data.examTitleAr}`;
    const textBody = [
      subject,
      `المحاولة: ${result.data.attemptNumber}`,
      `الدرجة: ${result.data.score} / ${result.data.totalPoints}`,
      `النسبة: ${result.data.scorePercentage}%`,
      `النتيجة: ${result.data.passed ? "ناجح" : "راسب"}`,
      "",
      "تجد ملف PDF الكامل المطابق لصفحة المنصة مرفقًا بهذه الرسالة.",
      "",
      "منصة سراج التعليمية — https://www.syraj.me",
    ].join("\n");

    await getMailer().sendMail({
      from,
      to: email,
      subject,
      text: textBody,
      html: buildAttemptReviewEmailHtml(result.data, getEmailBrandUrl()),
      attachments: [
        {
          filename: utf8Name,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });

    return NextResponse.json({ ok: true, sentTo: email });
  } catch (err) {
    console.error("POST attempt review email error:", err);
    return NextResponse.json({ error: "تعذر إرسال البريد الإلكتروني حاليًا." }, { status: 500 });
  }
}