import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dispatchScheduledNotification } from "@/lib/scheduled-notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization");
  const url = new URL(req.url);
  const querySecret = url.searchParams.get("secret");

  if (secret) {
    const validHeader = authHeader === `Bearer ${secret}`;
    const validQuery = querySecret === secret;
    if (!validHeader && !validQuery) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const now = new Date();
  const due = await prisma.scheduledNotification.findMany({
    where: {
      status: "pending",
      scheduledFor: { lte: now },
    },
    orderBy: { scheduledFor: "asc" },
    take: 20,
  });

  const results = [];
  for (const item of due) {
    try {
      const res = await dispatchScheduledNotification(item.id);
      if (res) {
        results.push({ id: item.id, title: item.title, recipientCount: res.recipientCount });
      }
    } catch (error) {
      console.error("[cron/notifications] failed for", item.id, error);
    }
  }

  return NextResponse.json({
    ok: true,
    checkedAt: now.toISOString(),
    dispatchedCount: results.length,
    results,
  });
}