import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dispatchScheduledNotification } from "@/lib/scheduled-notifications";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user?.id || (role !== "ADMIN" && role !== "admin")) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 403, ...NO_STORE });
  }

  const { id } = await context.params;
  const result = await dispatchScheduledNotification(id, { isManual: true });
  if (!result) {
    return NextResponse.json({ error: "الإشعار غير موجود" }, { status: 404, ...NO_STORE });
  }

  if (result.recipientCount === 0) {
    return NextResponse.json(
      { error: "لا يوجد مستخدمون ضمن الفئة المستهدفة حاليًا (0 مستخدم). اختر «جميع طلاب المنصة» أو تأكد من تسجيل حضور الطلاب أو تمييزهم كحاضرين من صفحة المستخدمين أولًا.", recipientCount: 0 },
      { status: 400, ...NO_STORE },
    );
  }

  return NextResponse.json({ success: true, ...result }, NO_STORE);
}