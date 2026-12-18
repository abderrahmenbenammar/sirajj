import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ categoryId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { categoryId } = await params;
  if (!UUID_RE.test(categoryId)) return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 404 });
  const body = await request.json();
  const slug = asText(body.slug);
  if (slug !== null && !/^[a-z0-9-]+$/.test(slug)) {
    return NextResponse.json({ error: "صيغة slug غير صالحة" }, { status: 400 });
  }
  const existing = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, nameAr: true, nameEn: true },
  });
  if (!existing) return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 404 });

  const nextNameAr = asText(body.nameAr);
  const explicitNameEn = asText(body.nameEn);
  let nameEnUpdate: string | undefined;
  let fallback = false;

  if (nextNameAr) {
    if (explicitNameEn && !needsEnglishTranslation(nextNameAr, explicitNameEn)) {
      nameEnUpdate = explicitNameEn;
    } else if (nextNameAr !== existing.nameAr || needsEnglishTranslation(nextNameAr, existing.nameEn)) {
      const translated = await translateBatchStrictArToEn([
        { key: "nameEn", text: nextNameAr, context: "category_name" },
      ]);
      if (translated.translatedKeys.includes("nameEn") || translated.skippedKeys.includes("nameEn")) {
        nameEnUpdate = translated.translations.nameEn;
      } else {
        fallback = true;
        if (nextNameAr !== existing.nameAr) nameEnUpdate = translated.translations.nameEn;
      }
    }
  } else if (explicitNameEn) {
    nameEnUpdate = explicitNameEn;
  }

  try {
    const category = await prisma.category.update({
      where: { id: categoryId },
      data: {
        nameAr: nextNameAr ?? undefined,
        nameEn: nameEnUpdate,
        slug: slug ?? undefined,
      },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(category, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "slug مستخدم مسبقًا" }, { status: 409 });
    }
    return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { categoryId } = await params;
  if (!UUID_RE.test(categoryId)) return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 404 });
  try {
    const libraryItems = await prisma.libraryItem.count({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    return NextResponse.json({ success: true, unlinkedLibraryItems: libraryItems });
  } catch {
    return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 404 });
  }
}