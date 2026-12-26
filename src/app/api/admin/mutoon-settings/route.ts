import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  matnPathSettingsSchema,
  resizeBlueprints,
} from "@/lib/matn-settings";
import { getMatnPathSettings, saveMatnPathSettings } from "@/lib/matn-settings.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { response } = await requireAdmin();
  if (response) return response;

  try {
    const settings = await getMatnPathSettings();
    return NextResponse.json({ ok: true, settings });
  } catch (error) {
    console.error("ADMIN_GET_MUTOON_SETTINGS_ERROR:", error);
    return NextResponse.json({ error: "تعذر جلب إعدادات المسار" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const { response } = await requireAdmin();
  if (response) return response;

  try {
    const raw = await request.json().catch(() => null);
    const parsed = matnPathSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "بيانات الإعدادات غير صالحة" },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const saved = await saveMatnPathSettings({
      ...data,
      lessonBlueprints: resizeBlueprints(data.lessonBlueprints, data.lessonsPerStage),
    });

    revalidatePath("/admin/mutoon");
    revalidatePath("/dashboard/mutoon");
    revalidatePath("/dashboard/mutoon/[matnId]", "page");

    return NextResponse.json({ ok: true, settings: saved });
  } catch (error) {
    console.error("ADMIN_SAVE_MUTOON_SETTINGS_ERROR:", error);
    return NextResponse.json({ error: "تعذر حفظ إعدادات المسار" }, { status: 500 });
  }
}

export async function DELETE() {
  const { response } = await requireAdmin();
  if (response) return response;

  try {
    const saved = await saveMatnPathSettings(DEFAULT_MATN_PATH_SETTINGS);
    revalidatePath("/admin/mutoon");
    revalidatePath("/dashboard/mutoon");
    revalidatePath("/dashboard/mutoon/[matnId]", "page");
    return NextResponse.json({ ok: true, settings: saved });
  } catch (error) {
    console.error("ADMIN_RESET_MUTOON_SETTINGS_ERROR:", error);
    return NextResponse.json({ error: "تعذر استعادة الإعدادات الافتراضية" }, { status: 500 });
  }
}