import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });

  const item = await prisma.libraryItem.findUnique({
    where: { id },
    include: {
      volumes: {
        orderBy: { volumeNumber: "asc" },
      },
    },
  });
  if (!item) return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });

  return NextResponse.json({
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
    volumeCount: item.volumes.length,
    volumes: item.volumes.map((v) => ({
      id: v.id,
      volumeNumber: v.volumeNumber,
      titleAr: v.titleAr,
      titleEn: v.titleEn,
      fileUrl: v.fileUrl,
      originalFilename: v.originalFilename,
      sizeBytes: v.sizeBytes,
      pages: v.pages,
    })),
  });
}