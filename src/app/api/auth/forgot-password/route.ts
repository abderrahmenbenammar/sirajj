import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createAuthToken, sendAuthEmail } from "@/lib/auth-mail";

const PRODUCTION_FALLBACK_URL = "https://www.syraj.me";
const ALLOWED_PROD_HOSTS = new Set(["www.syraj.me", "syraj.me", "sirajj-flame.vercel.app"]);

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "0.0.0.0" || h === "::1";
}

function normalizeHttpUrl(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const cleanPath = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

function resolveAppBaseUrl(request: Request): string {
  const configured = normalizeHttpUrl(process.env.APP_URL);
  const isVercel = Boolean(process.env.VERCEL);

  if (configured) {
    const hostname = new URL(configured).hostname;
    if (!isVercel || !isLocalHostname(hostname)) {
      return configured;
    }
  }

  const rawHostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const forwardedHost = (rawHostHeader.split(",")[0] ?? "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");

  if (ALLOWED_PROD_HOSTS.has(forwardedHost)) {
    return forwardedHost === "syraj.me" ? PRODUCTION_FALLBACK_URL : `https://${forwardedHost}`;
  }

  const vercelProdUrl = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim().toLowerCase();
  if (vercelProdUrl) {
    const clean = vercelProdUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "").replace(/:\d+$/, "");
    if (clean && !isLocalHostname(clean)) {
      if (ALLOWED_PROD_HOSTS.has(clean)) {
        return clean === "syraj.me" ? PRODUCTION_FALLBACK_URL : `https://${clean}`;
      }
      return `https://${clean}`;
    }
  }

  if (isVercel) {
    return PRODUCTION_FALLBACK_URL;
  }

  return "http://localhost:3000";
}

export async function POST(request: Request) {
  const { email } = await request.json();
  const normalizedEmail = String(email ?? "").trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (user) {
    try {
      await prisma.passwordResetToken.deleteMany({ where: { userId: user.id, used: false } });
      const { rawToken, tokenHash } = createAuthToken();
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          token: tokenHash,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const baseUrl = resolveAppBaseUrl(request);
      const url = `${baseUrl}/auth/reset-password?token=${rawToken}`;
      await sendAuthEmail(user.email, "إعادة تعيين كلمة المرور في سراج", url);
    } catch (error) {
      console.error("[auth] forgot-password email failed:", error instanceof Error ? error.message : error);
      return NextResponse.json(
        { success: false, error: "تعذر إرسال رابط إعادة التعيين حالياً، يرجى المحاولة لاحقاً" },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ success: true });
}