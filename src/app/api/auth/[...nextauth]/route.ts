import type { NextRequest } from "next/server";
import { handlers, REMEMBER_ME_MAX_AGE_SECONDS } from "@/auth";

const REMEMBER_COOKIE_NAME = "siraj-remember";
const SESSION_COOKIE_NAME_RE = /^(?:__Secure-|__Host-)?authjs\.session-token(?:\.\d+)?$/;

function parseCookieName(cookieLine: string): string {
  const idx = cookieLine.indexOf("=");
  return (idx >= 0 ? cookieLine.slice(0, idx) : cookieLine).trim();
}

function isDeletionCookie(cookieLine: string): boolean {
  const [pair, ...attrs] = cookieLine.split(";");
  const eqIdx = pair.indexOf("=");
  const value = eqIdx >= 0 ? pair.slice(eqIdx + 1).trim() : "";
  if (!value) return true;
  for (const attr of attrs) {
    const trimmed = attr.trim();
    const eq = trimmed.indexOf("=");
    const key = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim().toLowerCase();
    const val = eq >= 0 ? trimmed.slice(eq + 1).trim() : "";
    if (key === "max-age" && Number(val) <= 0) return true;
    if (key === "expires") {
      const ts = Date.parse(val);
      if (Number.isFinite(ts) && ts <= Date.now()) return true;
    }
  }
  return false;
}

function hasSecureAttribute(cookieLine: string): boolean {
  return cookieLine
    .split(";")
    .slice(1)
    .some((attr) => attr.trim().toLowerCase() === "secure");
}

function stripPersistenceAttributes(cookieLine: string): string {
  const [pair, ...attrs] = cookieLine.split(";");
  const kept = attrs.filter((attr) => {
    const trimmed = attr.trim();
    const eq = trimmed.indexOf("=");
    const key = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim().toLowerCase();
    return key !== "max-age" && key !== "expires";
  });
  return [pair.trim(), ...kept.map((a) => a.trim())].filter(Boolean).join("; ");
}

function isHttpsRequest(request: NextRequest, fallbackSecure: boolean): boolean {
  if (fallbackSecure) return true;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  return request.nextUrl.protocol === "https:";
}

function buildRememberCookie(value: "0" | "1" | "", secure: boolean, maxAge?: number): string {
  const parts = [
    `${REMEMBER_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (typeof maxAge === "number") {
    parts.push(`Max-Age=${maxAge}`);
  }
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function rewriteSessionCookies(
  response: Response,
  options: {
    makeSessionOnly: boolean;
    setRememberValue?: "0" | "1" | "";
    rememberMaxAge?: number;
    request: NextRequest;
  }
): Response {
  const setCookies = response.headers.getSetCookie();
  let hasActiveSessionCookie = false;
  let sessionCookieSecure = false;

  const rewritten = setCookies.map((cookieLine) => {
    const name = parseCookieName(cookieLine);
    if (!SESSION_COOKIE_NAME_RE.test(name)) {
      return cookieLine;
    }
    if (hasSecureAttribute(cookieLine)) {
      sessionCookieSecure = true;
    }
    if (isDeletionCookie(cookieLine)) {
      return cookieLine;
    }
    hasActiveSessionCookie = true;
    return options.makeSessionOnly ? stripPersistenceAttributes(cookieLine) : cookieLine;
  });

  const shouldAppendRemember =
    options.setRememberValue === "" ||
    (typeof options.setRememberValue === "string" && hasActiveSessionCookie);

  if ((!options.makeSessionOnly || !hasActiveSessionCookie) && !shouldAppendRemember) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  for (const cookieLine of rewritten) {
    headers.append("set-cookie", cookieLine);
  }

  if (shouldAppendRemember && typeof options.setRememberValue === "string") {
    const secure = isHttpsRequest(options.request, sessionCookieSecure);
    headers.append(
      "set-cookie",
      buildRememberCookie(options.setRememberValue, secure, options.rememberMaxAge)
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function readRememberMeFromRequest(request: NextRequest): Promise<boolean> {
  try {
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("application/json")) {
      const body = (await request.clone().json()) as { rememberMe?: unknown };
      const v = body?.rememberMe;
      return v === true || v === "true" || v === "1" || v === "on";
    }
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const params = new URLSearchParams(await request.clone().text());
      const v = (params.get("rememberMe") ?? "").trim().toLowerCase();
      return v === "true" || v === "1" || v === "on";
    }
    if (contentType.includes("multipart/form-data")) {
      const form = await request.clone().formData();
      const v = String(form.get("rememberMe") ?? "").trim().toLowerCase();
      return v === "true" || v === "1" || v === "on";
    }
  } catch {
    // Fallback to false if body cannot be parsed.
  }
  return false;
}

export async function GET(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const response = await handlers.GET(request);

  if (pathname.endsWith("/callback/google")) {
    return rewriteSessionCookies(response, {
      makeSessionOnly: false,
      setRememberValue: "1",
      rememberMaxAge: REMEMBER_ME_MAX_AGE_SECONDS,
      request,
    });
  }

  if (!pathname.endsWith("/session")) return response;
  if (request.cookies.get(REMEMBER_COOKIE_NAME)?.value !== "0") return response;

  return rewriteSessionCookies(response, {
    makeSessionOnly: true,
    request,
  });
}

export async function POST(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isCredentialsCallback = pathname.endsWith("/callback/credentials");
  const isSignOut = pathname.endsWith("/signout");
  const isSessionEndpoint = pathname.endsWith("/session");

  const rememberMe = isCredentialsCallback ? await readRememberMeFromRequest(request) : false;
  const response = await handlers.POST(request);

  if (isCredentialsCallback) {
    return rewriteSessionCookies(response, {
      makeSessionOnly: !rememberMe,
      setRememberValue: rememberMe ? "1" : "0",
      rememberMaxAge: rememberMe ? REMEMBER_ME_MAX_AGE_SECONDS : undefined,
      request,
    });
  }

  if (isSignOut) {
    return rewriteSessionCookies(response, {
      makeSessionOnly: false,
      setRememberValue: "",
      rememberMaxAge: 0,
      request,
    });
  }

  if (isSessionEndpoint && request.cookies.get(REMEMBER_COOKIE_NAME)?.value === "0") {
    return rewriteSessionCookies(response, {
      makeSessionOnly: true,
      request,
    });
  }

  return response;
}