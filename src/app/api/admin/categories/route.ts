import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { needsEnglishTranslation, translateBatchStrictArToEn } from "@/lib/translate-ar-en";

export const maxDuration = 60;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const nameAr = asText(body.nameAr);
  if (!nameAr) {
    return NextResponse.json({ error: "اسم التصنيف بالعربية مطلوب" }, { status: 400 });
  }
  const explicitSlug = asText(body.slug);
  if (explicitSlug !== null && !/^[a-z0-9-]+$/.test(explicitSlug)) {
    return NextResponse.json({ error: "صيغة slug غير صالحة" }, { status: 400 });
  }

  let nameEn = asText(body.nameEn);
  let fallback = false;
  if (needsEnglishTranslation(nameAr, nameEn)) {
    const translated = await translateBatchStrictArToEn([
      { key: "nameEn", text: nameAr, context: "category_name" },
    ]);
    nameEn = translated.translations.nameEn || nameAr;
    fallback = translated.failedKeys.length > 0;
  }
  const finalNameEn = nameEn ?? nameAr;
  const derived = slugify(finalNameEn);
  const base = explicitSlug ?? (derived || `category-${Date.now().toString(36)}`);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    try {
      const category = await prisma.category.create({ data: { nameAr, nameEn: finalNameEn, slug } });
      const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
      return NextResponse.json(category, { status: 201, headers });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
  return NextResponse.json({ error: "تعذر إنشاء التصنيف — slug مستخدم" }, { status: 409 });
}