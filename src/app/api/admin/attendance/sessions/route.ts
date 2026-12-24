import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAttendanceCode, hashAttendanceCode } from "@/lib/attendance";
import { findDuplicateAttendanceSession } from "@/lib/attendance-session-key";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_EXPIRY_ISO = "2099-12-31T23:59:59.000Z";

export async function GET(request: Request) {
  const { response } = await requireAdmin();
  if (response) return response;

  const url = new URL(request.url);
  if (url.searchParams.get("index") === "1") {
    const items = await prisma.attendanceSession.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true },
    });
    return NextResponse.json({ items });
  }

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
    scheduleMode?: "duration" | "datetime" | "never";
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

  const existingSessions = await prisma.attendanceSession.findMany({
    select: { id: true, title: true },
  });
  const duplicate = findDuplicateAttendanceSession(existingSessions, title);
  if (duplicate) {
    return NextResponse.json(
      {
        error: `لا يمكن إنشاء المجلس: يوجد مجلس محفوظ بالفعل بنفس الاسم والرقم («${duplicate.title}»). غيّر اسم الدورة الحضورية أو رقم المجلس.`,
        code: "DUPLICATE_SESSION",
        existingSessionId: duplicate.id,
      },
      { status: 409 }
    );
  }

  let expiresAt: Date;
  const wantsNever = body.scheduleMode === "never";
  const wantsDateTime = !wantsNever && (body.scheduleMode === "datetime" || (body.expiresAt !== undefined && body.expiresAt !== null));

  if (wantsNever) {
    expiresAt = new Date(NO_EXPIRY_ISO);
  } else if (wantsDateTime) {
    if (!body.expiresAt || typeof body.expiresAt !== "string") {
      return NextResponse.json({ error: "يرجى تحديد تاريخ ووقت انتهاء صحيح." }, { status: 400 });
    }
    const parsed = new Date(body.expiresAt);
    const now = Date.now();
    const maxFuture = now + 30 * 24 * 60 * 60_000;
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= now + 60_000) {
      return NextResponse.json({ error: "موعد الانتهاء يجب أن يكون في المستقبل (دقيقة على الأقل)." }, { status: 400 });
    }
    if (parsed.getTime() > maxFuture) {
      return NextResponse.json({ error: "موعد الانتهاء لا يمكن أن يتجاوز 30 يومًا من الآن." }, { status: 400 });
    }
    expiresAt = parsed;
  } else {
    const mins = Number(body.durationMinutes);
    if (!Number.isFinite(mins) || mins < 2 || mins > 1440) {
      return NextResponse.json({ error: "المدة بالدقائق يجب أن تكون بين 2 و1440 دقيقة." }, { status: 400 });
    }
    expiresAt = new Date(Date.now() + mins * 60_000);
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