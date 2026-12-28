import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildStreakDTO, DEFAULT_STUDY_TIMEZONE, getStudyDateKey } from "@/lib/matn-srs";

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function resolveTimeZone(raw: string | null): string {
  if (!raw || raw.length > 64) return DEFAULT_STUDY_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: raw }).format(new Date());
    return raw;
  } catch {
    return DEFAULT_STUDY_TIMEZONE;
  }
}

function parseDayKeyUtcMs(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysToKey(key: string, delta: number): string {
  const dt = new Date(parseDayKeyUtcMs(key) + delta * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function GET(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json(
      { error: "غير مصرح" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(req.url);
  const timeZone = resolveTimeZone(url.searchParams.get("tz"));
  const now = new Date();
  const todayKey = getStudyDateKey(now, timeZone);
  const yesterdayKey = addDaysToKey(todayKey, -1);

  const [lessonRows, matnRows, streakRow] = await Promise.all([
    prisma.lessonCompletion.findMany({
      where: { studentId: userId },
      select: { completedAt: true },
    }),
    prisma.matnLessonProgress.findMany({
      where: { userId, isCompleted: true, completedAt: { not: null } },
      select: { completedAt: true },
    }),
    prisma.userStudyStreak.findUnique({ where: { userId } }),
  ]);

  const matnStreak = buildStreakDTO(streakRow, now);
  const activeDays = new Set<string>();

  for (const row of lessonRows) {
    const key = getStudyDateKey(row.completedAt, timeZone);
    if (key <= todayKey) activeDays.add(key);
  }
  for (const row of matnRows) {
    if (!row.completedAt) continue;
    const key = getStudyDateKey(row.completedAt, timeZone);
    if (key <= todayKey) activeDays.add(key);
  }
  if (
    streakRow?.lastStudyDate &&
    DAY_KEY_RE.test(streakRow.lastStudyDate) &&
    streakRow.lastStudyDate <= todayKey
  ) {
    activeDays.add(streakRow.lastStudyDate);
  }

  const completedToday = activeDays.has(todayKey) || matnStreak.studiedToday;
  const frozenToday = !completedToday && matnStreak.freezeUsedToday;

  let streakFromDays = 0;
  let cursor = completedToday ? todayKey : yesterdayKey;
  while (activeDays.has(cursor)) {
    streakFromDays += 1;
    cursor = addDaysToKey(cursor, -1);
  }

  const currentStreak = Math.max(streakFromDays, matnStreak.currentStreak);
  const longestStreak = Math.max(matnStreak.longestStreak, currentStreak);

  let weeklyMask = "";
  for (let offset = -6; offset <= 0; offset += 1) {
    const key = addDaysToKey(todayKey, offset);
    const active = activeDays.has(key) || (offset === 0 && completedToday);
    weeklyMask += active ? "1" : "0";
  }

  return NextResponse.json(
    {
      ok: true,
      dateKey: todayKey,
      timeZone,
      completedToday,
      frozenToday,
      streak: currentStreak,
      longestStreak,
      todayXp: matnStreak.todayXp,
      dailyGoalXp: matnStreak.dailyGoalXp,
      streakFreezeCount: matnStreak.streakFreezeCount,
      weeklyMask,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}