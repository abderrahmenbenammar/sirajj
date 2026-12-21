import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeArabicText } from "@/lib/text-normalization";

type SearchResultItem = {
  id: string;
  type: "course" | "lesson" | "library" | "exam" | "matn";
  titleAr: string;
  titleEn: string | null;
  subtitle: string | null;
  href: string;
  score: number;
};

function buildArabicVariants(raw: string): string[] {
  const clean = raw.trim();
  const norm = normalizeArabicText(clean);
  const set = new Set<string>([clean, norm]);

  if (norm) {
    const expanded = norm
      .replace(/ا/g, "[اأإآ]")
      .replace(/ه/g, "[هة]")
      .replace(/ي/g, "[ييى]");
    set.add(expanded);
  }

  return Array.from(set).filter((v) => v.length >= 2);
}

function scoreMatch(queryNorm: string, ...texts: Array<string | null | undefined>): number {
  if (!queryNorm) return 0;
  let best = 0;
  for (const t of texts) {
    if (!t) continue;
    const n = normalizeArabicText(t).toLowerCase();
    if (n === queryNorm) best = Math.max(best, 100);
    else if (n.startsWith(queryNorm)) best = Math.max(best, 80);
    else if (n.includes(queryNorm)) best = Math.max(best, 60);
  }
  return best;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const typeFilter = (searchParams.get("type") ?? "all").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 20) || 20, 1), 50);

  if (q.length < 2) {
    return NextResponse.json({ query: q, total: 0, results: [] });
  }

  const queryNorm = normalizeArabicText(q).toLowerCase();
  const terms = Array.from(new Set([q, normalizeArabicText(q)].filter((t) => t.length >= 2)));
  const variants = buildArabicVariants(q);

  const should = (t: string) => typeFilter === "all" || typeFilter === t;

  const [courses, lessons, libraryItems, exams, mutoon] = await Promise.all([
    should("course")
      ? prisma.course.findMany({
          where: {
            OR: terms.flatMap((t) => [
              { titleAr: { contains: t, mode: "insensitive" } },
              { titleEn: { contains: t, mode: "insensitive" } },
              { shortDescriptionAr: { contains: t, mode: "insensitive" } },
            ]),
          },
          take: limit,
          select: { id: true, titleAr: true, titleEn: true, path: true },
        })
      : [],
    should("lesson")
      ? prisma.lesson.findMany({
          where: {
            OR: terms.flatMap((t) => [
              { titleAr: { contains: t, mode: "insensitive" } },
              { titleEn: { contains: t, mode: "insensitive" } },
            ]),
          },
          take: limit,
          select: {
            id: true,
            courseId: true,
            orderIndex: true,
            titleAr: true,
            titleEn: true,
            course: { select: { titleAr: true } },
          },
        })
      : [],
    should("library")
      ? prisma.libraryItem.findMany({
          where: {
            OR: terms.flatMap((t) => [
              { titleAr: { contains: t, mode: "insensitive" } },
              { titleEn: { contains: t, mode: "insensitive" } },
              { authorName: { contains: t, mode: "insensitive" } },
            ]),
          },
          take: limit,
          select: { id: true, titleAr: true, titleEn: true, authorName: true },
        })
      : [],
    should("exam")
      ? prisma.exam.findMany({
          where: {
            OR: terms.flatMap((t) => [
              { titleAr: { contains: t, mode: "insensitive" } },
              { titleEn: { contains: t, mode: "insensitive" } },
            ]),
          },
          take: limit,
          select: { id: true, titleAr: true, titleEn: true, course: { select: { titleAr: true } } },
        })
      : [],
    should("matn")
      ? prisma.matn.findMany({
          where: {
            OR: terms.flatMap((t) => [
              { title: { contains: t, mode: "insensitive" } },
              { description: { contains: t, mode: "insensitive" } },
            ]),
          },
          take: limit,
          select: { id: true, title: true, description: true },
        })
      : [],
  ]);

  const results: SearchResultItem[] = [];

  for (const c of courses) {
    results.push({
      id: c.id,
      type: "course",
      titleAr: c.titleAr,
      titleEn: c.titleEn,
      subtitle: String(c.path ?? "دورة"),
      href: `/courses/${c.id}`,
      score: scoreMatch(queryNorm, c.titleAr, c.titleEn, String(c.path ?? "")) + 15,
    });
  }

  for (const l of lessons) {
    results.push({
      id: l.id,
      type: "lesson",
      titleAr: l.titleAr,
      titleEn: l.titleEn,
      subtitle: `${l.course.titleAr} · درس ${l.orderIndex}`,
      href: `/courses/${l.courseId}/lessons/${l.id}`,
      score: scoreMatch(queryNorm, l.titleAr, l.titleEn, l.course.titleAr) + 5,
    });
  }

  for (const item of libraryItems) {
    results.push({
      id: item.id,
      type: "library",
      titleAr: item.titleAr,
      titleEn: item.titleEn,
      subtitle: item.authorName ?? "المكتبة",
      href: `/library/${item.id}`,
      score: scoreMatch(queryNorm, item.titleAr, item.titleEn, item.authorName) + 8,
    });
  }

  for (const e of exams) {
    results.push({
      id: e.id,
      type: "exam",
      titleAr: e.titleAr,
      titleEn: e.titleEn,
      subtitle: e.course?.titleAr ?? "اختبار",
      href: `/exams/${e.id}`,
      score: scoreMatch(queryNorm, e.titleAr, e.titleEn, e.course?.titleAr),
    });
  }

  for (const m of mutoon) {
    results.push({
      id: m.id,
      type: "matn",
      titleAr: m.title,
      titleEn: null,
      subtitle: m.description ?? "متن",
      href: `/dashboard/mutoon/${m.id}`,
      score: scoreMatch(queryNorm, m.title, m.description) + 6,
    });
  }

  results.sort((a, b) => b.score - a.score);
  const sliced = results.slice(0, limit);

  return NextResponse.json({
    query: q,
    normalizedQuery: queryNorm,
    variantsCount: variants.length,
    total: sliced.length,
    results: sliced,
  });
}
