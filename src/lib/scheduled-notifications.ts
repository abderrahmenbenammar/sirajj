import { prisma } from "@/lib/prisma";
import { sendPushToUsersWithReport } from "@/lib/push";
import { sendFcmToUsersWithReport } from "@/lib/fcm";

export const DEFAULT_TZ = "Africa/Algiers";

export async function resolveTargetUserIds(targetAudience: string): Promise<string[]> {
  if (targetAudience === "attendance") {
    const [records, markedUsers] = await Promise.all([
      prisma.attendanceRecord.findMany({
        select: { studentId: true },
        distinct: ["studentId"],
      }),
      prisma.user.findMany({
        where: { isAttendanceMember: true },
        select: { id: true },
      }),
    ]);
    return Array.from(new Set([...records.map((r) => r.studentId), ...markedUsers.map((u) => u.id)]));
  }

  const users = await prisma.user.findMany({
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/**
 * Compute the next UTC Date for a weekly schedule given dayOfWeek (0=Sun..6=Sat)
 * and timeOfDay ("HH:MM") in Africa/Algiers (UTC+1, no DST).
 */
export function computeNextWeeklyRun(dayOfWeek: number, timeOfDay: string, after: Date = new Date()): Date {
  const [hStr, mStr] = timeOfDay.split(":");
  const hour = Number(hStr ?? 0);
  const minute = Number(mStr ?? 0);
  const algiersOffsetMs = 60 * 60 * 1000; // UTC+1

  const localNow = new Date(after.getTime() + algiersOffsetMs);
  const currentDay = localNow.getUTCDay();
  let deltaDays = (dayOfWeek - currentDay + 7) % 7;

  const candidateLocalMs = Date.UTC(
    localNow.getUTCFullYear(),
    localNow.getUTCMonth(),
    localNow.getUTCDate() + deltaDays,
    hour,
    minute,
    0,
    0,
  );
  let candidateUtc = new Date(candidateLocalMs - algiersOffsetMs);

  if (candidateUtc.getTime() <= after.getTime() + 30_000) {
    deltaDays += 7;
    const nextLocalMs = Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate() + deltaDays,
      hour,
      minute,
      0,
      0,
    );
    candidateUtc = new Date(nextLocalMs - algiersOffsetMs);
  }

  return candidateUtc;
}

export async function dispatchScheduledNotification(id: string, options?: { isManual?: boolean }) {
  const item = await prisma.scheduledNotification.findUnique({ where: { id } });
  if (!item) return null;

  const userIds = await resolveTargetUserIds(item.targetAudience);
  const link = item.link || "/dashboard";

  if (userIds.length === 0 && options?.isManual) {
    return { item, recipientCount: 0, pushReport: null, fcmReport: null };
  }

  let pushReport: unknown = null;
  let fcmReport: unknown = null;

  if (userIds.length > 0) {
    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        title: item.title,
        message: item.message,
        link,
      })),
    });

    [pushReport, fcmReport] = await Promise.all([
      sendPushToUsersWithReport(userIds, { title: item.title, body: item.message, url: link }),
      sendFcmToUsersWithReport(userIds, { title: item.title, body: item.message, url: link }),
    ]);
  }

  const now = new Date();
  const isWeekly =
    item.recurrence === "weekly" &&
    typeof item.dayOfWeek === "number" &&
    typeof item.timeOfDay === "string";

  const updated = await prisma.scheduledNotification.update({
    where: { id: item.id },
    data: {
      ...(userIds.length > 0 ? { lastSentAt: now, sentCount: { increment: 1 } } : {}),
      status: isWeekly ? "pending" : "sent",
      scheduledFor: isWeekly
        ? computeNextWeeklyRun(item.dayOfWeek!, item.timeOfDay!, now)
        : item.scheduledFor,
    },
  });

  return { item: updated, recipientCount: userIds.length, pushReport, fcmReport };
}