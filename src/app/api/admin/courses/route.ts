import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { isCoursePath } from "@/lib/course-paths";
import { normalizeLibraryItemIds, libraryItemsExist } from "@/lib/course-references";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const [courses, instructors] = await Promise.all([
    prisma.course.findMany({
      include: {
        lessons: { orderBy: { orderIndex: "asc" } },
        instructor: { select: { nameAr: true, nameEn: true } },
        libraryReferences: {
          include: { libraryItem: { select: { id: true, type: true, titleAr: true, titleEn: true, authorName: true } } },
          orderBy: { orderIndex: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.instructor.findMany({ orderBy: { nameAr: "asc" } }),
  ]);
  // Mfeature_video_duration_cancelled: computedDurationSeconds set to null since YouTube duration feature is cancelled
  const withDurations = courses.map((course) => ({ ...course, computedDurationSeconds: null }));
  return NextResponse.json({ courses: withDurations, instructors });
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asDurationSeconds(value: unknown): number | null | "INVALID" {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return "INVALID";
  if (value === 0) return null;
  return value;
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const body = await request.json();
  const titleAr = asText(body.titleAr) ?? asText(body.title);
  if (!titleAr) {
    return NextResponse.json({ error: "بيانات الدورة غير صحيحة" }, { status: 400 });
  }
  const path = asText(body.path);
  if (!isCoursePath(path)) {
    return NextResponse.json({ error: "المسار مطلوب (BEGINNER أو INTERMEDIATE أو ADVANCED)" }, { status: 400 });
  }
  const instructorId = asText(body.instructorId);
  if (instructorId && !(await prisma.instructor.findUnique({ where: { id: instructorId }, select: { id: true } }))) {
    return NextResponse.json({ error: "المدرّس غير موجود" }, { status: 400 });
  }
  const libraryItemIds = normalizeLibraryItemIds(body.libraryItemIds);
  if (libraryItemIds === null) {
    return NextResponse.json({ error: "معرفات المراجع غير صحيحة" }, { status: 400 });
  }
  if (!(await libraryItemsExist(prisma, libraryItemIds))) {
    return NextResponse.json({ error: "أحد عناصر المكتبة المختارة غير موجود" }, { status: 400 });
  }
  const durationSeconds = asDurationSeconds(body.durationSeconds);
  if (durationSeconds === "INVALID") {
    return NextResponse.json({ error: "مدة الدورة غير صحيحة" }, { status: 400 });
  }

  const shortDescriptionAr = asText(body.shortDescriptionAr) ?? asText(body.description);
  const curriculumAr = asText(body.curriculumAr);
  const instructorNameAr = asText(body.instructorNameAr);

  let titleEn = asText(body.titleEn);
  let shortDescriptionEn = asText(body.shortDescriptionEn);
  let curriculumEn = asText(body.curriculumEn);
  let instructorNameEn = asText(body.instructorNameEn);

  const items: TranslationItem[] = [];
  if (needsEnglishTranslation(titleAr, titleEn)) {
    items.push({ key: "titleEn", text: titleAr, context: "course_title" });
  }
  if (shortDescriptionAr && needsEnglishTranslation(shortDescriptionAr, shortDescriptionEn)) {
    items.push({ key: "shortDescriptionEn", text: shortDescriptionAr, context: "course_description" });
  }
  if (curriculumAr && needsEnglishTranslation(curriculumAr, curriculumEn)) {
    items.push({ key: "curriculumEn", text: curriculumAr, context: "course_curriculum" });
  }
  if (instructorNameAr && needsEnglishTranslation(instructorNameAr, instructorNameEn)) {
    items.push({ key: "instructorNameEn", text: instructorNameAr, context: "instructor_name" });
  }

  let fallback = false;
  if (items.length > 0) {
    const result = await translateBatchStrictArToEn(items);
    if ("titleEn" in result.translations) titleEn = result.translations.titleEn;
    if ("shortDescriptionEn" in result.translations) shortDescriptionEn = result.translations.shortDescriptionEn;
    if ("curriculumEn" in result.translations) curriculumEn = result.translations.curriculumEn;
    if ("instructorNameEn" in result.translations) instructorNameEn = result.translations.instructorNameEn;
    fallback = result.failedKeys.length > 0;
  }

  const course = await prisma.$transaction(async (tx) => {
    return tx.course.create({
      data: {
        titleAr,
        titleEn: titleEn ?? titleAr,
        shortDescriptionAr,
        shortDescriptionEn,
        curriculumAr,
        curriculumEn,
        instructorNameAr,
        instructorNameEn,
        path,
        instructorId,
        durationSeconds,
        coverImageUrl: asText(body.coverImageUrl) ?? asText(body.image),
        ...(libraryItemIds.length > 0
          ? {
              libraryReferences: {
                create: libraryItemIds.map((libraryItemId, orderIndex) => ({ libraryItemId, orderIndex })),
              },
            }
          : {}),
      },
    });
  });
  const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
  return NextResponse.json(course, { status: 201, headers });
}