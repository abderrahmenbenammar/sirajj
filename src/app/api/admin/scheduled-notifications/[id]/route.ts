import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user?.id || (role !== "ADMIN" && role !== "admin")) {
    return null;
  }
  return session.user.id;
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "غير مصرح" }, { status: 403, ...NO_STORE });

  const { id } = await context.params;
  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.status === "string" && ["pending", "paused", "sent"].includes(body.status)) {
    data.status = body.status;
  }
  if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
  if (typeof body.message === "string" && body.message.trim()) data.message = body.message.trim();

  const updated = await prisma.scheduledNotification.update({
    where: { id },
    data,
  });

  return NextResponse.json({ item: updated }, NO_STORE);
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "غير مصرح" }, { status: 403, ...NO_STORE });

  const { id } = await context.params;
  await prisma.scheduledNotification.delete({ where: { id } });

  return NextResponse.json({ success: true }, NO_STORE);
}