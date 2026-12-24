import crypto from "node:crypto";
import nodemailer from "nodemailer";

export const DEFAULT_SENDER_NAME = "منصة سراج التعليمية";
export const DEFAULT_PLATFORM_URL = "https://www.syraj.me";

export interface MailAddress {
  name: string;
  address: string;
}

function stripWrappingQuotes(value: string): string {
  let v = value.trim();
  while (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getEmailBrandUrl(): string {
  const raw = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (raw) {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === "https:" && host !== "localhost" && host !== "127.0.0.1") {
        return parsed.origin;
      }
    } catch {
      // Fallback to canonical production domain.
    }
  }
  return DEFAULT_PLATFORM_URL;
}

export function resolveMailFrom(): MailAddress | null {
  const rawFrom = stripWrappingQuotes(process.env.SMTP_FROM ?? "");
  const fallbackUser = stripWrappingQuotes(process.env.SMTP_USER ?? "");

  if (rawFrom) {
    const match = /^(.*?)<([^<>]+)>$/.exec(rawFrom);
    if (match) {
      const name = stripWrappingQuotes(match[1] ?? "");
      const address = stripWrappingQuotes(match[2] ?? "");
      if (address && address.includes("@")) {
        return {
          name:
            name && name.toLowerCase() !== address.toLowerCase()
              ? name
              : DEFAULT_SENDER_NAME,
          address,
        };
      }
    }
    if (rawFrom.includes("@") && !/\s/.test(rawFrom)) {
      return { name: DEFAULT_SENDER_NAME, address: rawFrom };
    }
  }

  if (fallbackUser && fallbackUser.includes("@")) {
    return { name: DEFAULT_SENDER_NAME, address: fallbackUser };
  }

  return null;
}

export function buildSirajActionEmailHtml(params: {
  title: string;
  actionUrl: string;
  actionLabel?: string;
}): string {
  const brandUrl = getEmailBrandUrl();
  const logoUrl = `${brandUrl}/siraj-logo.png`;
  const safeTitle = escapeHtml(params.title);
  const safeUrl = escapeHtml(params.actionUrl);
  const safeLabel = escapeHtml(params.actionLabel ?? "متابعة إلى منصة سراج");
  const safeBrandUrl = escapeHtml(brandUrl);

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:Arial,'Segoe UI',Tahoma,sans-serif;direction:rtl;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f4f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:20px 24px;border-bottom:3px solid #047857;background-color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="56" valign="middle" style="padding-left:12px;">
                    <img src="${logoUrl}" alt="${DEFAULT_SENDER_NAME}" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:contain;border-radius:10px;background-color:#ffffff;" />
                  </td>
                  <td valign="middle" style="text-align:right;">
                    <div style="font-size:18px;font-weight:700;color:#065f46;line-height:1.3;">${DEFAULT_SENDER_NAME}</div>
                    <div style="font-size:12px;color:#065f46;margin-top:2px;" dir="ltr"><a href="${safeBrandUrl}" target="_blank" rel="noopener noreferrer" style="color:#065f46;text-decoration:none;"><span style="color:#065f46;text-decoration:none;">${escapeHtml(brandUrl.replace(/^https?:\/\//i, ""))}</span></a></div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;text-align:right;">
              <h1 style="margin:0 0 12px 0;font-size:19px;font-weight:700;color:#111827;line-height:1.5;">${safeTitle}</h1>
              <p style="margin:0 0 22px 0;font-size:14px;color:#374151;line-height:1.7;">اضغط على الزر أدناه لإكمال طلبك عبر ${DEFAULT_SENDER_NAME}.</p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px 0;">
                <tr>
                  <td style="border-radius:10px;background-color:#047857;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${safeLabel}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 6px 0;font-size:12px;color:#6b7280;">إذا لم يعمل الزر، انسخ الرابط التالي وافتحه في المتصفح:</p>
              <p style="margin:0;font-size:12px;line-height:1.6;word-break:break-all;" dir="ltr">
                <a href="${safeUrl}" style="color:#047857;text-decoration:underline;">${safeUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background-color:#f9fafb;border-top:1px solid #e5e7eb;text-align:right;font-size:12px;color:#6b7280;line-height:1.6;">
              إن لم تطلب هذه الرسالة، يمكنك تجاهلها بأمان.<br />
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

export function createAuthToken() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return { rawToken, tokenHash: crypto.createHash("sha256").update(rawToken).digest("hex") };
}

export function getMailer() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
}

export async function sendAuthEmail(to: string, subject: string, url: string) {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  const from = resolveMailFrom();

  if (!host || !user || !pass || !from) {
    if (process.env.NODE_ENV !== "production") console.info("[auth] SMTP not configured; skipping send");
    throw new Error("SMTP configuration is incomplete (missing host, user, password, or from)");
  }

  await getMailer().sendMail({
    from,
    to,
    subject,
    text: `${DEFAULT_SENDER_NAME}\n\n${subject}\n\n${url}\n\n${getEmailBrandUrl()}`,
    html: buildSirajActionEmailHtml({ title: subject, actionUrl: url }),
  });
}