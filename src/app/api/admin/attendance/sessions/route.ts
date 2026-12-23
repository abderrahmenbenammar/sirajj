import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAttendanceCode, hashAttendanceCode } from "@/lib/attendance";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  const { response } = await requireAdmin();
  if (response) return response;

  const sessions = await prisma.attendanceSession.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      title: true,
      courseId: true,
      lessonId: true,
      standaloneExamId: true,
      transcriptText: true,
      expiresAt: true,
      isOpen: true,
      createdAt: true,
      course: { select: { titleAr: true } },
      lesson: { select: { titleAr: true } },
      _count: { select: { records: true } },
    },
  });

  return NextResponse.json({ sessions });
}

export async function POST(request: Request) {
  const { user, response } = await requireAdmin();
  if (response) return response;

  let body: {
    courseId?: string;
    lessonId?: string | null;
    examId?: string | null;
    transcriptText?: string | null;
    title?: string;
    durationMinutes?: number;
    expiresAt?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const title = (body.title ?? "").trim();
  let courseId = (body.courseId ?? "").trim();
  if (!courseId) {
    const fallbackCourse = await prisma.course.findFirst({ select: { id: true } });
    if (!fallbackCourse) return NextResponse.json({ error: "NO_COURSE_AVAILABLE" }, { status: 400 });
    courseId = fallbackCourse.id;
  }
  if (!title) {
    return NextResponse.json({ error: "MISSING_FIELDS" }, { status: 400 });
  }

  let expiresAt: Date;
  if (body.expiresAt && typeof body.expiresAt === "string") {
    const parsed = new Date(body.expiresAt);
    const now = Date.now();
    const maxFuture = now + 30 * 24 * 60 * 60_000; // 30 days max
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= now + 60_000) {
      return NextResponse.json({ error: "موعد الانتهاء يجب أن يكون في المستقبل (دقيقة على الأقل)." }, { status: 400 });
    }
    if (parsed.getTime() > maxFuture) {
      return NextResponse.json({ error: "موعد الانتهاء لا يمكن أن يتجاوز 30 يومًا من الآن." }, { status: 400 });
    }
    expiresAt = parsed;
  } else {
    const durationMinutes = Math.min(Math.max(Number(body.durationMinutes ?? 25) || 25, 2), 1440);
    expiresAt = new Date(Date.now() + durationMinutes * 60_000);
  }

  const rawCode = generateAttendanceCode(6);
  const codeHash = hashAttendanceCode(rawCode);
  const examId = body.examId && UUID_RE.test(body.examId.trim()) ? body.examId.trim() : null;
  const transcriptText = (body.transcriptText ?? "").trim() || null;

  const created = await prisma.attendanceSession.create({
    data: {
      courseId,
      lessonId: body.lessonId || null,
      standaloneExamId: examId,
      transcriptText,
      createdById: user.id,
      title,
      codeHash,
      expiresAt,
      isOpen: true,
    },
    select: {
      id: true,
      title: true,
      courseId: true,
      lessonId: true,
      standaloneExamId: true,
      transcriptText: true,
      expiresAt: true,
      isOpen: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ session: created, code: rawCode }, { status: 201 });
}