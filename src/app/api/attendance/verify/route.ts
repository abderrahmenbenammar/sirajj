import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  hashClientIp,
  sanitizeUserAgent,
  verifyAttendanceCodeHash,
} from "@/lib/attendance";

export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { sessionId?: string; code?: string };
  try {
    body = (await request.json()) as { sessionId?: string; code?: string };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const code = (body.code ?? "").trim();
  if (code.length < 4) {
    return NextResponse.json({ error: "INVALID_CODE" }, { status: 400 });
  }

  const candidates = await prisma.attendanceSession.findMany({
    where: {
      ...(body.sessionId ? { id: body.sessionId } : {}),
      isOpen: true,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      id: true,
      title: true,
      courseId: true,
      lessonId: true,
      standaloneExamId: true,
      codeHash: true,
      expiresAt: true,
      exams: {
        select: { id: true, titleAr: true },
        take: 1,
      },
    },
  });

  const matched = candidates.find((s) => verifyAttendanceCodeHash(code, s.codeHash));
  if (!matched) {
    return NextResponse.json(
      { error: "CODE_MISMATCH_OR_EXPIRED", messageAr: "الرمز غير صحيح أو انتهت صلاحية الجلسة." },
      { status: 403 }
    );
  }

  const ipHash = hashClientIp(
    request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip")
  );
  const userAgent = sanitizeUserAgent(request.headers.get("user-agent"));

  const existingRecord = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_studentId: {
        sessionId: matched.id,
        studentId: userId,
      },
    },
    select: { id: true },
  });

  const record = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId: matched.id,
        studentId: userId,
      },
    },
    update: {
      status: "verified",
      method: "code",
      verifiedAt: new Date(),
      ipHash,
      userAgent,
    },
    create: {
      sessionId: matched.id,
      studentId: userId,
      status: "verified",
      method: "code",
      ipHash,
      userAgent,
    },
    select: { id: true, status: true, verifiedAt: true },
  });

  let attendanceVerifiedCount: number;
  if (!existingRecord) {
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { attendanceVerifiedCount: { increment: 1 } },
      select: { attendanceVerifiedCount: true },
    });
    attendanceVerifiedCount = updatedUser.attendanceVerifiedCount;
  } else {
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { attendanceVerifiedCount: true },
    });
    attendanceVerifiedCount = currentUser?.attendanceVerifiedCount ?? 1;
  }

  let exam: { id: string; titleAr: string } | null = matched.exams[0] ?? null;
  if (!exam && matched.standaloneExamId) {
    exam = await prisma.exam.findUnique({
      where: { id: matched.standaloneExamId },
      select: { id: true, titleAr: true },
    });
  }

  return NextResponse.json({
    verified: true,
    attendanceVerifiedCount,
    session: {
      id: matched.id,
      title: matched.title,
      courseId: matched.courseId,
      lessonId: matched.lessonId,
      standaloneExamId: matched.standaloneExamId,
      expiresAt: matched.expiresAt,
    },
    record,
    exam,
  });
}