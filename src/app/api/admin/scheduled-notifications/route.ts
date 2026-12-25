import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { computeNextWeeklyRun, DEFAULT_TZ } from "@/lib/scheduled-notifications";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user?.id || (role !== "ADMIN" && role !== "admin")) {
    return null;
  }
  return session.user.id;
}

export async function GET() {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "غير مصرح" }, { status: 403, ...NO_STORE });

  const items = await prisma.scheduledNotification.findMany({
    orderBy: [{ status: "asc" }, { scheduledFor: "asc" }],
  });

  return NextResponse.json({ items }, NO_STORE);
}

export async function POST(req: Request) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "غير مصرح" }, { status: 403, ...NO_STORE });

  try {
    const body = await req.json();
    const title = String(body.title ?? "").trim();
    const message = String(body.message ?? "").trim();
    const link = String(body.link ?? "/dashboard").trim() || "/dashboard";
    const targetAudience = body.targetAudience === "attendance" ? "attendance" : "all";
    const recurrence = body.recurrence === "weekly" ? "weekly" : "once";

    if (!title || !message) {
      return NextResponse.json({ error: "العنوان والرسالة مطلوبان" }, { status: 400, ...NO_STORE });
    }

    let scheduledFor: Date;
    let dayOfWeek: number | null = null;
    let timeOfDay: string | null = null;

    if (recurrence === "weekly") {
      dayOfWeek = Number(body.dayOfWeek);
      timeOfDay = String(body.timeOfDay ?? "").trim();
      if (Number.isNaN(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6 || !/^\d{2}:\d{2}$/.test(timeOfDay)) {
        return NextResponse.json({ error: "يرجى تحديد اليوم والوقت بدقة" }, { status: 400, ...NO_STORE });
      }
      scheduledFor = computeNextWeeklyRun(dayOfWeek, timeOfDay);
    } else {
      const rawDate = String(body.scheduledFor ?? "").trim();
      if (!rawDate) {
        return NextResponse.json({ error: "يرجى تحديد تاريخ ووقت الإرسال" }, { status: 400, ...NO_STORE });
      }
      // Treat datetime-local input as Africa/Algiers (UTC+1) if no timezone offset is attached
      const withTz = /Z|[+-]\d{2}:\d{2}$/.test(rawDate) ? rawDate : `${rawDate}:00+01:00`;
      scheduledFor = new Date(withTz);
      if (Number.isNaN(scheduledFor.getTime())) {
        return NextResponse.json({ error: "صيغة التاريخ غير صالحة" }, { status: 400, ...NO_STORE });
      }
    }

    const created = await prisma.scheduledNotification.create({
      data: {
        title,
        message,
        link,
        targetAudience,
        recurrence,
        scheduledFor,
        dayOfWeek,
        timeOfDay,
        timezone: DEFAULT_TZ,
        status: "pending",
        createdById: adminId,
      },
    });

    return NextResponse.json({ item: created }, { status: 201, ...NO_STORE });
  } catch (error) {
    console.error("[admin/scheduled-notifications] POST failed", error);
    return NextResponse.json({ error: "تعذر إنشاء الإشعار المجدول" }, { status: 500, ...NO_STORE });
  }
}