import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAttendanceCode, hashAttendanceCode } from "@/lib/attendance";
import { findDuplicateAttendanceSession } from "@/lib/attendance-session-key";

type Context = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_EXPIRY_ISO = "2099-12-31T23:59:59.000Z";

export async function GET(_request: Request, { params }: Context) {
  const { response } = await requireAdmin();
  if (response) return response;

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "INVALID_ID" }, { status: 400 });
  }

  const attendanceSession = await prisma.attendanceSession.findUnique({
    where: { id },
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
      records: {
        orderBy: { verifiedAt: "desc" },
        select: {
          id: true,
          status: true,
          method: true,
          verifiedAt: true,
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              attendanceVerifiedCount: true,
            },
          },
        },
      },
    },
  });

  if (!attendanceSession) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({ session: attendanceSession });
}

export async function PATCH(request: Request, { params }: Context) {
  const { response } = await requireAdmin();
  if (response) return response;

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "INVALID_ID" }, { status: 400 });
  }

  let body: {
    action?: "close" | "open" | "rotate" | "extend" | "save_transcript" | "link_exam" | "update";
    extraMinutes?: number;
    extendMinutes?: number;
    transcriptText?: string | null;
    standaloneExamId?: string | null;
    title?: string;
    courseId?: string;
    isOpen?: boolean;
    scheduleMode?: "keep" | "duration" | "datetime" | "never";
    durationMinutes?: number;
    expiresAt?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const existing = await prisma.attendanceSession.findUnique({
    where: { id },
    select: { id: true, title: true, expiresAt: true, isOpen: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  let rawCode: string | null = null;
  const data: {
    title?: string;
    courseId?: string;
    isOpen?: boolean;
    expiresAt?: Date;
    codeHash?: string;
    transcriptText?: string | null;
    standaloneExamId?: string | null;
  } = {};

  if (body.action === "close") data.isOpen = false;
  else if (body.action === "open") data.isOpen = true;
  else if (body.action === "rotate") {
    rawCode = generateAttendanceCode(6);
    data.codeHash = hashAttendanceCode(rawCode);
    data.isOpen = true;
  } else if (body.action === "extend") {
    if (existing.expiresAt.getUTCFullYear() < 2099) {
      const mins = Math.min(Math.max(Number(body.extraMinutes ?? body.extendMinutes ?? 15) || 15, 1), 180);
      const base = Math.max(existing.expiresAt.getTime(), Date.now());
      data.expiresAt = new Date(base + mins * 60_000);
    }
    data.isOpen = true;
  } else if (body.action === "save_transcript") {
    data.transcriptText = (body.transcriptText ?? "").trim() || null;
    if (body.standaloneExamId && UUID_RE.test(body.standaloneExamId.trim())) {
      data.standaloneExamId = body.standaloneExamId.trim();
    }
  } else if (body.action === "link_exam") {
    const candidate = (body.standaloneExamId ?? "").trim();
    if (!UUID_RE.test(candidate)) {
      return NextResponse.json({ error: "INVALID_EXAM_ID" }, { status: 400 });
    }
    const targetExam = await prisma.exam.findUnique({
      where: { id: candidate },
      select: { id: true },
    });
    if (!targetExam) {
      return NextResponse.json({ error: "EXAM_NOT_FOUND" }, { status: 404 });
    }
    data.standaloneExamId = candidate;
  } else if (body.action === "update") {
    if (body.title !== undefined) {
      const nextTitle = body.title.trim();
      if (!nextTitle) {
        return NextResponse.json({ error: "عنوان الجلسة مطلوب." }, { status: 400 });
      }
      if (nextTitle !== existing.title) {
        const allSessions = await prisma.attendanceSession.findMany({
          select: { id: true, title: true },
        });
        const duplicate = findDuplicateAttendanceSession(allSessions, nextTitle, id);
        if (duplicate) {
          return NextResponse.json(
            {
              error: `يوجد مجلس آخر محفوظ بالفعل بنفس الاسم والرقم («${duplicate.title}»). غيّر اسم الدورة الحضورية أو رقم المجلس.`,
              code: "DUPLICATE_SESSION",
            },
            { status: 409 }
          );
        }
      }
      data.title = nextTitle;
    }

    if (body.courseId !== undefined) {
      const nextCourseId = body.courseId.trim();
      if (!nextCourseId) {
        return NextResponse.json({ error: "يرجى اختيار الدورة." }, { status: 400 });
      }
      const targetCourse = await prisma.course
        .findUnique({ where: { id: nextCourseId }, select: { id: true } })
        .catch(() => null);
      if (!targetCourse) {
        return NextResponse.json({ error: "الدورة المختارة غير موجودة." }, { status: 404 });
      }
      data.courseId = targetCourse.id;
    }

    if (body.standaloneExamId !== undefined) {
      if (body.standaloneExamId === null || body.standaloneExamId.trim() === "") {
        data.standaloneExamId = null;
      } else {
        const candidate = body.standaloneExamId.trim();
        if (!UUID_RE.test(candidate)) {
          return NextResponse.json({ error: "معرّف الاختبار غير صالح." }, { status: 400 });
        }
        const targetExam = await prisma.exam.findUnique({
          where: { id: candidate },
          select: { id: true },
        });
        if (!targetExam) {
          return NextResponse.json({ error: "الاختبار المختار غير موجود." }, { status: 404 });
        }
        data.standaloneExamId = targetExam.id;
      }
    }

    if (typeof body.isOpen === "boolean") {
      data.isOpen = body.isOpen;
    }

    const mode = body.scheduleMode ?? "keep";
    if (mode === "never") {
      data.expiresAt = new Date(NO_EXPIRY_ISO);
    } else if (mode === "datetime") {
      if (!body.expiresAt || typeof body.expiresAt !== "string") {
        return NextResponse.json({ error: "يرجى تحديد تاريخ ووقت انتهاء صحيح." }, { status: 400 });
      }
      const parsed = new Date(body.expiresAt);
      const now = Date.now();
      const maxFuture = now + 30 * 24 * 60 * 60_000;
      if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= now + 60_000) {
        return NextResponse.json(
          { error: "موعد الانتهاء يجب أن يكون في المستقبل (دقيقة على الأقل)." },
          { status: 400 }
        );
      }
      if (parsed.getTime() > maxFuture) {
        return NextResponse.json(
          { error: "موعد الانتهاء لا يمكن أن يتجاوز 30 يومًا من الآن." },
          { status: 400 }
        );
      }
      data.expiresAt = parsed;
    } else if (mode === "duration") {
      const mins = Number(body.durationMinutes);
      if (!Number.isFinite(mins) || mins < 2 || mins > 1440) {
        return NextResponse.json(
          { error: "المدة بالدقائق يجب أن تكون بين 2 و1440 دقيقة." },
          { status: 400 }
        );
      }
      data.expiresAt = new Date(Date.now() + mins * 60_000);
    } else if (mode !== "keep") {
      return NextResponse.json({ error: "وضع الصلاحية غير صالح." }, { status: 400 });
    }
  } else {
    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  }

  const updated = await prisma.attendanceSession.update({
    where: { id },
    data,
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

  return NextResponse.json({ session: updated, code: rawCode });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { response } = await requireAdmin();
  if (response) return response;

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "INVALID_ID" }, { status: 400 });
  }

  const existing = await prisma.attendanceSession.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  await prisma.attendanceSession.delete({ where: { id } });
  return NextResponse.json({ deleted: true, id });
}
