import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";

const HASH_SALT = process.env.ATTENDANCE_CODE_PEPPER || process.env.NEXTAUTH_SECRET || "siraj-attendance-pepper";

export function generateAttendanceCode(length = 6): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function hashAttendanceCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, "");
  return crypto
    .createHmac("sha256", HASH_SALT)
    .update(normalized)
    .digest("hex");
}

export function verifyAttendanceCodeHash(rawCode: string, expectedHash: string): boolean {
  const candidate = hashAttendanceCode(rawCode);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashClientIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const clean = ip.split(",")[0]?.trim();
  if (!clean) return null;
  return crypto
    .createHmac("sha256", HASH_SALT)
    .update(`ip:${clean}`)
    .digest("hex");
}

export function sanitizeUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  return ua.trim().slice(0, 300);
}

export type AttendanceGateResult =
  | { allowed: true; required: false }
  | { allowed: true; required: true; sessionId: string; recordId: string }
  | { allowed: false; required: true; reason: "SESSION_MISSING" | "SESSION_CLOSED" | "SESSION_EXPIRED" | "NOT_VERIFIED" | "REVOKED"; messageAr: string };

export async function verifyStudentExamAttendance(
  examId: string,
  studentId: string
): Promise<AttendanceGateResult> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: { id: true, attendanceSessionId: true },
  });

  if (!exam || !exam.attendanceSessionId) {
    return { allowed: true, required: false };
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: exam.attendanceSessionId },
    select: { id: true, isOpen: true, expiresAt: true },
  });

  if (!session) {
    return {
      allowed: false,
      required: true,
      reason: "SESSION_MISSING",
      messageAr: "جلسة الحضور المرتبطة بهذا الاختبار غير موجودة.",
    };
  }

  const record = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId,
      },
    },
    select: { id: true, status: true },
  });

  if (!record) {
    if (!session.isOpen) {
      return {
        allowed: false,
        required: true,
        reason: "SESSION_CLOSED",
        messageAr: "تم إغلاق باب تسجيل الحضور لهذه الجلسة.",
      };
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      return {
        allowed: false,
        required: true,
        reason: "SESSION_EXPIRED",
        messageAr: "انتهت مهلة رمز الحضور للدرس الحضوري.",
      };
    }
    return {
      allowed: false,
      required: true,
      reason: "NOT_VERIFIED",
      messageAr: "يلزم تأكيد حضورك في الدرس الحضوري أولًا قبل دخول الاختبار.",
    };
  }

  if (record.status === "revoked") {
    return {
      allowed: false,
      required: true,
      reason: "REVOKED",
      messageAr: "تم تعليق اعتماد حضورك في هذه الجلسة؛ راجع الأستاذ.",
    };
  }

  return {
    allowed: true,
    required: true,
    sessionId: session.id,
    recordId: record.id,
  };
}

export type AttendanceTimerInfo = {
  sessionId: string;
  title: string;
  expiresAt: string;
  isOpen: boolean;
  serverTime: string;
};

export async function getExamAttendanceTimer(examId: string): Promise<AttendanceTimerInfo | null> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      id: true,
      attendanceSession: {
        select: { id: true, title: true, expiresAt: true, isOpen: true },
      },
    },
  });
  if (!exam) return null;

  const session =
    exam.attendanceSession ??
    (await prisma.attendanceSession.findFirst({
      where: { standaloneExamId: exam.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, expiresAt: true, isOpen: true },
    }));

  if (!session || session.expiresAt.getUTCFullYear() >= 2099) return null;

  return {
    sessionId: session.id,
    title: session.title,
    expiresAt: session.expiresAt.toISOString(),
    isOpen: session.isOpen,
    serverTime: new Date().toISOString(),
  };
}