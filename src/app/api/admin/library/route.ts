import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

const libraryTypes = ["book", "article", "research", "lecture"] as const;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  return NextResponse.json(await prisma.libraryItem.findMany({ orderBy: { createdAt: "desc" } }));
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const type = String(body.type ?? "").toLowerCase();
  const titleAr = asText(body.titleAr) ?? asText(body.title);
  if (!libraryTypes.includes(type as (typeof libraryTypes)[number]) || !titleAr) {
    return NextResponse.json({ error: "بيانات عنصر المكتبة غير صحيحة" }, { status: 400 });
  }
  let categoryId = asText(body.categoryId);
  const categoryText = asText(body.category);
  if (!categoryId && categoryText) {
    const found = await prisma.category.findFirst({
      where: { OR: [{ nameAr: categoryText }, { nameEn: categoryText }, { slug: categoryText.toLowerCase().replace(/\s+/g, "-") }] },
      select: { id: true },
    });
    categoryId = found?.id ?? null;
  } else if (categoryId && !(await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) {
    return NextResponse.json({ error: "التصنيف غير موجود" }, { status: 400 });
  }
  const publishedAt = body.publishedAt ? new Date(body.publishedAt) : null;
  const coverImageUrl = asText(body.coverImageUrl);
  if (coverImageUrl && !/^https?:\/\//i.test(coverImageUrl)) {
    return NextResponse.json({ error: "رابط صورة الغلاف غير صالح" }, { status: 400 });
  }

  const descriptionAr = asText(body.descriptionAr) ?? asText(body.content);
  let titleEn = asText(body.titleEn);
  let descriptionEn = asText(body.descriptionEn) ?? asText(body.description);

  const items: TranslationItem[] = [];
  if (needsEnglishTranslation(titleAr, titleEn)) {
    items.push({ key: "titleEn", text: titleAr, context: "library_title" });
  }
  if (descriptionAr && needsEnglishTranslation(descriptionAr, descriptionEn)) {
    items.push({ key: "descriptionEn", text: descriptionAr, context: "library_description" });
  }

  let fallback = false;
  if (items.length > 0) {
    const result = await translateBatchStrictArToEn(items);
    if ("titleEn" in result.translations) titleEn = result.translations.titleEn;
    if ("descriptionEn" in result.translations) descriptionEn = result.translations.descriptionEn;
    fallback = result.failedKeys.length > 0;
  }

  const item = await prisma.libraryItem.create({
    data: {
      type,
      titleAr,
      titleEn: titleEn ?? titleAr,
      authorName: asText(body.authorName) ?? asText(body.author),
      descriptionAr,
      descriptionEn,
      contentUrl: asText(body.contentUrl) ?? asText(body.mediaUrl) ?? "",
      categoryId,
      coverImageUrl,
      publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
    },
  });
  const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
  return NextResponse.json(item, { status: 201, headers });
}