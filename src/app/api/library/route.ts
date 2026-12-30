import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const LIBRARY_TYPES = ["book", "article", "research", "lecture"] as const;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asInt(value: unknown, fallback: number): number | null {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

// Public library listing over real library_items.
// Search uses case-insensitive matching (backed by pg_trgm indexes);
// type narrows the result. Paginated via take/skip.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const type = asText(searchParams.get("type"));
  const q = asText(searchParams.get("q"));
  const take = asInt(searchParams.get("take"), 100);
  const skip = asInt(searchParams.get("skip"), 0);

  if (type && !(LIBRARY_TYPES as readonly string[]).includes(type)) {
    return NextResponse.json({ error: "نوع العنصر غير صالح" }, { status: 400 });
  }
  if (take === null || take < 1 || take > 200 || skip === null || skip < 0) {
    return NextResponse.json({ error: "قيم التقسيم غير صالحة" }, { status: 400 });
  }

  const where = {
    ...(type ? { type } : {}),
    ...(q
      ? {
          OR: [
            { titleAr: { contains: q, mode: "insensitive" as const } },
            { titleEn: { contains: q, mode: "insensitive" as const } },
            { authorName: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.libraryItem.count({ where }),
    prisma.libraryItem.findMany({
      where,
      select: {
        id: true,
        type: true,
        titleAr: true,
        titleEn: true,
        authorName: true,
        descriptionAr: true,
        descriptionEn: true,
        contentUrl: true,
        coverImageUrl: true,
        publishedAt: true,
        createdAt: true,
        _count: {
          select: { volumes: true },
        },
      },
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take,
      skip,
    }),
  ]);

  return NextResponse.json(
    {
      total,
      items: rows.map((item) => ({
        id: item.id,
        type: item.type,
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        authorName: item.authorName,
        descriptionAr: item.descriptionAr,
        descriptionEn: item.descriptionEn,
        contentUrl: item.contentUrl,
        coverImageUrl: item.coverImageUrl,
        publishedAt: item.publishedAt,
        createdAt: item.createdAt,
        volumeCount: item._count.volumes,
      })),
    },
    { headers: { "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=180" } },
  );
}