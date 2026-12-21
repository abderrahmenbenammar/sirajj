import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAttendanceCode, hashAttendanceCode } from "@/lib/attendance";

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
    title?: string;
    durationMinutes?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const courseId = (body.courseId ?? "").trim();
  const title = (body.title ?? "").trim();
  if (!courseId || !title) {
    return NextResponse.json({ error: "MISSING_FIELDS" }, { status: 400 });
  }

  const durationMinutes = Math.min(Math.max(Number(body.durationMinutes ?? 20) || 20, 2), 180);
  const expiresAt = new Date(Date.now() + durationMinutes * 60_000);
  const rawCode = generateAttendanceCode(6);
  const codeHash = hashAttendanceCode(rawCode);

  const created = await prisma.attendanceSession.create({
    data: {
      courseId,
      lessonId: body.lessonId || null,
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
      expiresAt: true,
      isOpen: true,
      createdAt: true,
    },
  });

  if (body.examId) {
    await prisma.exam.update({
      where: { id: body.examId },
      data: { attendanceSessionId: created.id },
    });
  }

  return NextResponse.json({ session: created, code: rawCode }, { status: 201 });
}