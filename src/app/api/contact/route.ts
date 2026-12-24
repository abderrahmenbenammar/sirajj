import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SENDER_NAME,
  getEmailBrandUrl,
  getMailer,
  resolveMailFrom,
} from "@/lib/auth-mail";

export const runtime = "nodejs";
export const maxDuration = 30;

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;
const DEFAULT_CONTACT_EMAIL = "syraj.me@gmail.com";

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sanitizeHeaderValue(value: string, maxLen = 140): string {
  return value.replace(/[\r\n<>"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveContactRecipients(): string[] {
  const raw = (process.env.CONTACT_EMAIL ?? "").trim();
  if (raw) {
    const parsed = raw
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item && !/[\r\n]/.test(item) && EMAIL_RE.test(item));
    if (parsed.length > 0) return parsed;
  }
  return [DEFAULT_CONTACT_EMAIL];
}

function buildContactNotificationHtml(params: {
  name: string;
  email: string;
  subject: string;
  message: string;
  sentAt: Date;
}): string {
  const brandUrl = getEmailBrandUrl();
  const adminContactUrl = `${brandUrl}/admin/contact`;
  const logoUrl = `${brandUrl}/siraj-logo.png`;
  const safeName = escapeHtml(params.name);
  const safeEmail = escapeHtml(params.email);
  const safeSubject = escapeHtml(params.subject);
  const safeMessageHtml = escapeHtml(params.message).replace(/\r?\n/g, "<br />");
  const safeAdminUrl = escapeHtml(adminContactUrl);
  const safeBrandUrl = escapeHtml(brandUrl);
  const formattedDate = params.sentAt.toLocaleString("ar-DZ", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Algiers",
  });

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>رسالة جديدة من صفحة اتصل بنا</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:Arial,'Segoe UI',Tahoma,sans-serif;direction:rtl;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f4f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:20px 24px;border-bottom:3px solid #047857;background-color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="56" valign="middle" style="padding-left:12px;">
                    <img src="${logoUrl}" alt="${DEFAULT_SENDER_NAME}" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:contain;border-radius:10px;background-color:#ffffff;" />
                  </td>
                  <td valign="middle" style="text-align:right;">
                    <div style="font-size:18px;font-weight:700;color:#065f46;line-height:1.3;">${DEFAULT_SENDER_NAME}</div>
                    <div style="font-size:12px;color:#6b7280;margin-top:2px;">رسالة جديدة من نموذج «اتصل بنا»</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;text-align:right;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:20px;border:1px solid #e5e7eb;border-radius:12px;background-color:#f9fafb;">
                <tr>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:13px;color:#6b7280;width:110px;">المرسل</td>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:14px;font-weight:700;color:#111827;">${safeName}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:13px;color:#6b7280;">البريد</td>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:14px;" dir="ltr" align="right"><a href="mailto:${safeEmail}" style="color:#047857;text-decoration:none;">${safeEmail}</a></td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:13px;color:#6b7280;">الموضوع</td>
                  <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:14px;font-weight:700;color:#111827;">${safeSubject}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:13px;color:#6b7280;">الوقت</td>
                  <td style="padding:10px 14px;font-size:13px;color:#374151;">${escapeHtml(formattedDate)}</td>
                </tr>
              </table>
              <div style="font-size:13px;font-weight:700;color:#065f46;margin-bottom:8px;">نص الرسالة</div>
              <div style="padding:16px;border-radius:12px;border:1px solid #d1fae5;background-color:#ecfdf5;font-size:14px;line-height:1.8;color:#111827;word-break:break-word;">
                ${safeMessageHtml}
              </div>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px;">
                <tr>
                  <td style="border-radius:10px;background-color:#047857;">
                    <a href="${safeAdminUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">عرض الرسائل في لوحة الإدارة</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;background-color:#f9fafb;border-top:1px solid #e5e7eb;text-align:right;font-size:12px;color:#6b7280;line-height:1.6;">
              يمكنك الرد مباشرةً على هذه الرسالة ليصل ردك إلى بريد المرسل.<br />
              <a href="${safeBrandUrl}" style="color:#065f46;text-decoration:none;font-weight:600;">${DEFAULT_SENDER_NAME}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// Public contact form. Guests allowed (no user FK in schema).
// Any userId sent by the client is ignored — nothing here is attributed.
export async function POST(request: Request) {
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = null;
  }

  if (!body) {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }

  const name = asText(body.name);
  const email = asText(body.email);
  const subject = asText(body.subject);
  const message = asText(body.message);

  if (!name || !subject || !message) {
    return NextResponse.json({ error: "الاسم والموضوع والرسالة حقول مطلوبة" }, { status: 400 });
  }
  if (!email || email.length > 254 || /[\r\n]/.test(email) || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "البريد الإلكتروني غير صالح" }, { status: 400 });
  }

  const normalizedEmail = email.toLowerCase();
  const sentAt = new Date();
  await prisma.contactMessage.create({
    data: { name, email: normalizedEmail, subject, message },
  });

  let emailed = false;
  const from = resolveMailFrom();
  const recipients = resolveContactRecipients();

  if (
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    from &&
    recipients.length > 0
  ) {
    try {
      const safeHeaderSubject = sanitizeHeaderValue(subject, 120);
      const safeSenderName = sanitizeHeaderValue(name, 80);
      const mailSubject = `رسالة جديدة (اتصل بنا): ${safeHeaderSubject}`;
      const brandUrl = getEmailBrandUrl();
      const textBody = [
        `رسالة جديدة من نموذج اتصل بنا في ${DEFAULT_SENDER_NAME}`,
        "",
        `المرسل: ${name}`,
        `البريد الإلكتروني: ${normalizedEmail}`,
        `الموضوع: ${subject}`,
        "",
        "نص الرسالة:",
        message,
        "",
        `لوحة الإدارة: ${brandUrl}/admin/contact`,
      ].join("\n");

      await getMailer().sendMail({
        from,
        to: recipients,
        replyTo: safeSenderName
          ? { name: safeSenderName, address: normalizedEmail }
          : normalizedEmail,
        subject: mailSubject,
        text: textBody,
        html: buildContactNotificationHtml({
          name,
          email: normalizedEmail,
          subject,
          message,
          sentAt,
        }),
      });
      emailed = true;
    } catch (error) {
      console.error(
        "[contact] SMTP notification failed:",
        error instanceof Error ? error.message : error
      );
    }
  } else {
    console.warn("[contact] SMTP not fully configured; saved to database only");
  }

  return NextResponse.json({ success: true, emailed }, { status: 201 });
}