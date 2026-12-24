import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { sendPushToUsersWithReport } from "@/lib/push";
import { sendFcmToUsersWithReport } from "@/lib/fcm";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401, ...NO_STORE });
  }

  const title = "إشعار تجريبي من سراج";
  const body = "وصل هذا الإشعار بنجاح للتحقق من التنبيهات والنغمة.";
  const link = "/dashboard/settings";

  try {
    const created = await prisma.notification.create({
      data: { userId, title, message: body, link },
      select: { id: true },
    });

    const [webPush, fcm] = await Promise.all([
      sendPushToUsersWithReport([userId], { title, body, url: link }),
      sendFcmToUsersWithReport([userId], { title, body, url: link }),
    ]);

    return NextResponse.json(
      {
        success: true,
        notificationId: created.id,
        webPush,
        fcm,
      },
      NO_STORE,
    );
  } catch (error) {
    console.error("[notifications/test] failed", userId, error);
    return NextResponse.json(
      { error: "تعذر إرسال الإشعار التجريبي، حاول مجددًا" },
      { status: 500, ...NO_STORE },
    );
  }
}