import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { COURSE_PATH_LABELS } from "@/lib/course-paths";

export async function GET() {
  const courses = await prisma.course.findMany({
    select: {
      id: true,
      titleAr: true,
      titleEn: true,
      instructorNameAr: true,
      instructorNameEn: true,
      shortDescriptionAr: true,
      shortDescriptionEn: true,
      coverImageUrl: true,
      path: true,
      durationSeconds: true,
      instructor: { select: { nameAr: true, nameEn: true } },
      lessons: {
        select: { id: true, titleAr: true, titleEn: true, videoUrl: true },
        orderBy: { orderIndex: "asc" },
      },
      libraryReferences: {
        select: {
          libraryItem: {
            select: {
              id: true,
              type: true,
              titleAr: true,
              titleEn: true,
              authorName: true,
              contentUrl: true,
              category: { select: { nameAr: true, nameEn: true } },
            },
          },
        },
        orderBy: { orderIndex: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json(courses.map((course) => ({
    id: course.id,
    title: course.titleAr,
    titleEn: course.titleEn,
    instructor: course.instructorNameAr ?? course.instructor?.nameAr ?? "",
    instructorEn: course.instructorNameEn ?? course.instructor?.nameEn ?? "",
    description: course.shortDescriptionAr ?? "",
    descriptionEn: course.shortDescriptionEn ?? "",
    image: course.coverImageUrl ?? "",
    path: course.path,
    pathAr: COURSE_PATH_LABELS[course.path].ar,
    pathEn: COURSE_PATH_LABELS[course.path].en,
    duration: `${course.lessons.length} درس`,
    // Manual course duration (seconds, NULL = unspecified). The single
    // source of course length; never computed from lesson videos here.
    durationSeconds: course.durationSeconds,
    lessons: course.lessons.length,
    curriculum: course.lessons.map((lesson) => ({ id: lesson.id, title: lesson.titleAr, titleEn: lesson.titleEn, duration: "", type: "video", videoUrl: lesson.videoUrl })),
    references: course.libraryReferences.map((ref) => ({
      id: ref.libraryItem.id,
      type: ref.libraryItem.type,
      titleAr: ref.libraryItem.titleAr,
      titleEn: ref.libraryItem.titleEn,
      authorName: ref.libraryItem.authorName,
      contentUrl: ref.libraryItem.contentUrl,
      categoryAr: ref.libraryItem.category?.nameAr ?? null,
      categoryEn: ref.libraryItem.category?.nameEn ?? null,
    })),
  })), { headers: { "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=180" } });
}