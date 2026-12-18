import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ itemId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIBRARY_TYPES = ["book", "article", "research", "lecture"] as const;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function resolveCategory(categoryId: unknown): Promise<string | null | "INVALID"> {
  if (categoryId === null || categoryId === undefined || categoryId === "") return null;
  if (typeof categoryId !== "string") return "INVALID";
  const found = await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } });
  return found ? categoryId : "INVALID";
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { itemId } = await params;
  if (!UUID_RE.test(itemId)) return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
  const body = (await request.json()) as Record<string, unknown>;

  if (body.type !== undefined && !(LIBRARY_TYPES as readonly string[]).includes(String(body.type).toLowerCase())) {
    return NextResponse.json({ error: "نوع العنصر غير صالح" }, { status: 400 });
  }
  const categoryId = await resolveCategory(body.categoryId);
  if (categoryId === "INVALID") {
    return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 400 });
  }

  let coverImageUrl: string | null | undefined;
  if (body.coverImageUrl === undefined) {
    coverImageUrl = undefined;
  } else {
    const trimmed = asText(body.coverImageUrl);
    coverImageUrl = trimmed || null;
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      return NextResponse.json({ error: "رابط صورة الغلاف غير صالح" }, { status: 400 });
    }
  }

  const existing = await prisma.libraryItem.findUnique({
    where: { id: itemId },
    select: { id: true, titleAr: true, titleEn: true, descriptionAr: true, descriptionEn: true },
  });
  if (!existing) return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });

  const nextTitleAr = asText(body.titleAr) ?? asText(body.title);
  const explicitTitleEn = asText(body.titleEn);
  const hasDescriptionAr = "descriptionAr" in body;
  const nextDescriptionAr = hasDescriptionAr ? asText(body.descriptionAr) : undefined;
  const explicitDescriptionEn = asText(body.descriptionEn) ?? asText(body.description);

  const pending: TranslationItem[] = [];
  const changedArKeys = new Set<string>();
  let titleEnUpdate: string | undefined;
  let descriptionEnUpdate: string | null | undefined;

  if (nextTitleAr) {
    if (explicitTitleEn && !needsEnglishTranslation(nextTitleAr, explicitTitleEn)) {
      titleEnUpdate = explicitTitleEn;
    } else if (nextTitleAr !== existing.titleAr || needsEnglishTranslation(nextTitleAr, existing.titleEn)) {
      pending.push({ key: "titleEn", text: nextTitleAr, context: "library_title" });
      if (nextTitleAr !== existing.titleAr) changedArKeys.add("titleEn");
    }
  } else if (explicitTitleEn) {
    titleEnUpdate = explicitTitleEn;
  }

  if (hasDescriptionAr) {
    if (nextDescriptionAr === null) {
      descriptionEnUpdate = explicitDescriptionEn ?? null;
    } else if (nextDescriptionAr) {
      if (explicitDescriptionEn && !needsEnglishTranslation(nextDescriptionAr, explicitDescriptionEn)) {
        descriptionEnUpdate = explicitDescriptionEn;
      } else if (nextDescriptionAr !== existing.descriptionAr || needsEnglishTranslation(nextDescriptionAr, existing.descriptionEn)) {
        pending.push({ key: "descriptionEn", text: nextDescriptionAr, context: "library_description" });
        if (nextDescriptionAr !== existing.descriptionAr) changedArKeys.add("descriptionEn");
      }
    }
  } else if (explicitDescriptionEn) {
    descriptionEnUpdate = explicitDescriptionEn;
  }

  let fallback = false;
  if (pending.length > 0) {
    const result = await translateBatchStrictArToEn(pending);
    fallback = result.failedKeys.length > 0;
    for (const item of pending) {
      const ok = result.translatedKeys.includes(item.key) || result.skippedKeys.includes(item.key);
      if (ok || changedArKeys.has(item.key)) {
        if (item.key === "titleEn") titleEnUpdate = result.translations.titleEn;
        if (item.key === "descriptionEn") descriptionEnUpdate = result.translations.descriptionEn;
      }
    }
  }

  try {
    const item = await prisma.libraryItem.update({
      where: { id: itemId },
      data: {
        type: body.type !== undefined ? String(body.type).toLowerCase() : undefined,
        titleAr: nextTitleAr ?? undefined,
        titleEn: titleEnUpdate,
        authorName: asText(body.authorName) ?? asText(body.author) ?? undefined,
        descriptionAr: hasDescriptionAr ? nextDescriptionAr : undefined,
        descriptionEn: descriptionEnUpdate,
        contentUrl: asText(body.contentUrl) ?? asText(body.mediaUrl) ?? undefined,
        categoryId: body.categoryId === null || body.categoryId === "" ? null : (categoryId ?? undefined),
        coverImageUrl,
      },
    });
    const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(item, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { itemId } = await params;
  if (!UUID_RE.test(itemId)) return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
  try {
    await prisma.libraryItem.delete({ where: { id: itemId } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
  }
}