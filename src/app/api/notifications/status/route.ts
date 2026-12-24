import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/push";
import { isFcmConfigured } from "@/lib/fcm";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401, ...NO_STORE });
  }

  try {
    const [webSubscriptionCount, nativeDeviceCount, user] = await Promise.all([
      prisma.pushSubscription.count({ where: { userId } }),
      prisma.devicePushToken.count({ where: { userId } }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { notificationSoundEnabled: true },
      }),
    ]);

    return NextResponse.json(
      {
        vapidConfigured: isWebPushConfigured(),
        vapidPublicKey: getVapidPublicKey(),
        fcmConfigured: isFcmConfigured(),
        webSubscriptionCount,
        nativeDeviceCount,
        soundEnabled: user?.notificationSoundEnabled ?? true,
      },
      NO_STORE,
    );
  } catch (error) {
    console.error("[notifications/status] failed", userId, error);
    return NextResponse.json({ error: "تعذر جلب حالة الإشعارات" }, { status: 500, ...NO_STORE });
  }
}