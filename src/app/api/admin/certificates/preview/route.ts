import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  formatDateAr,
  formatDurationDetailed,
  formatScore,
  gradeFor,
  verifyUrlFor,
} from "@/lib/certificates/layout";
import {
  renderCertificateImage,
  type CertificateRenderData,
} from "@/lib/certificates/render";
import { certificateDataToPdf } from "@/lib/certificates/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_STUDENT_NAME = 140;
const MAX_COURSE_TITLE = 200;
const MAX_CODE_LEN = 32;
const MAX_DURATION_SECONDS = 360000;

function cleanParam(value: string | null, fallback: string, maxLen: number): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function parseScore(value: string | null): number {
  const n = Number(value ?? "95");
  if (!Number.isFinite(n)) return 95;
  return Math.min(100, Math.max(0, Math.round(n * 100) / 100));
}

function parseDate(value: string | null): Date {
  const raw = (value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const parsed = new Date(`${raw}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function parseDuration(searchParams: URLSearchParams): number | null {
  if (searchParams.get("durationUnknown") === "1") return null;
  const raw = searchParams.get("durationSeconds");
  if (raw === null || raw.trim() === "" || raw.trim().toLowerCase() === "null") {
    return null;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_DURATION_SECONDS, Math.max(0, Math.round(n)));
}

function sanitizeCode(value: string | null): string {
  const cleaned = cleanParam(value, "SIRAJ-2026-PREVIEW", MAX_CODE_LEN)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
  return cleaned || "SIRAJ-2026-PREVIEW";
}

// Admin-only live certificate studio endpoint. Uses the exact student renderers
// (PNG + PDF) and performs zero database writes.
export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { searchParams } = new URL(request.url);

  if (searchParams.get("meta") === "courses") {
    try {
      const courses = await prisma.course.findMany({
        select: { id: true, titleAr: true, titleEn: true, durationSeconds: true },
        orderBy: { titleAr: "asc" },
      });
      return NextResponse.json(courses, {
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      });
    } catch (error) {
      console.error("[admin/certificates/preview] failed to load courses", error);
      return NextResponse.json({ error: "تعذر تحميل الدورات" }, { status: 500 });
    }
  }

  const format = searchParams.get("format") === "pdf" ? "pdf" : "png";
  const download = searchParams.get("download") === "1";
  const studentName = cleanParam(
    searchParams.get("studentName"),
    "عبد الرحمن بن عمار",
    MAX_STUDENT_NAME,
  );
  const courseTitle = cleanParam(
    searchParams.get("courseTitle"),
    "شرح نواقض الإسلام",
    MAX_COURSE_TITLE,
  );
  const score = parseScore(searchParams.get("score"));
  const issueDate = parseDate(searchParams.get("date"));
  const durationSeconds = parseDuration(searchParams);
  const code = sanitizeCode(searchParams.get("code"));

  const renderData: CertificateRenderData = {
    studentName,
    courseTitle,
    scoreText: formatScore(score),
    gradeText: gradeFor(score),
    dateText: formatDateAr(issueDate),
    durationText: formatDurationDetailed(durationSeconds),
    code,
    verifyUrl: verifyUrlFor(code),
  };

  const disposition = download ? "attachment" : "inline";

  try {
    if (format === "pdf") {
      const pdf = await certificateDataToPdf(renderData);
      return new Response(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(pdf.length),
          "Content-Disposition": `${disposition}; filename="siraj-preview-${code}.pdf"`,
          "Cache-Control": "private, no-store, max-age=0",
        },
      });
    }

    const png = await renderCertificateImage(renderData);
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
        "Content-Disposition": `${disposition}; filename="siraj-preview-${code}.png"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("[admin/certificates/preview] render failed", error);
    return NextResponse.json({ error: "تعذر توليد معاينة الشهادة" }, { status: 500 });
  }
}