import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAttendanceCode, hashAttendanceCode } from "@/lib/attendance";

type Context = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    action?: "close" | "open" | "rotate" | "extend" | "save_transcript" | "link_exam";
    extraMinutes?: number;
    extendMinutes?: number;
    transcriptText?: string | null;
    standaloneExamId?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const existing = await prisma.attendanceSession.findUnique({
    where: { id },
    select: { id: true, expiresAt: true, isOpen: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  let rawCode: string | null = null;
  const data: {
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
