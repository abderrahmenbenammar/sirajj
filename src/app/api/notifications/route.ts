import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

const MAX_NOTIFICATIONS = 30;
const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401, ...NO_STORE });
  }

  try {
    const notifications = await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: MAX_NOTIFICATIONS,
      select: {
        id: true,
        title: true,
        message: true,
        link: true,
        read: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        notifications: notifications.map((notification) => ({
          id: notification.id,
          title: notification.title,
          message: notification.message,
          link: notification.link,
          read: notification.read,
          createdAt: notification.createdAt.toISOString(),
        })),
      },
      NO_STORE
    );
  } catch (error) {
    console.error("[notifications] failed to load notifications", userId, error);
    return NextResponse.json({ notifications: [] }, NO_STORE);
  }
}