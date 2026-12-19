import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { COURSE_PATH_LABELS } from "@/lib/course-paths";
import { loadCourseGate } from "@/lib/lesson-gate";

type Context = { params: Promise<{ id: string }> };

// Course.id is a UUID in the v2 schema: anything else can never match,
// so reject it early with 404 instead of letting Prisma throw P2023.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });
  const [course, session] = await Promise.all([
    prisma.course.findUnique({
      where: { id },
      include: {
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
    }),
    auth(),
  ]);
  if (!course) return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });
  const studentId = session?.user?.id ?? null;
  const [entry, completionRows, gate] = await Promise.all([
    studentId
      ? prisma.studentCourseProgress.findUnique({
          where: { studentId_courseId: { studentId, courseId: course.id } },
          select: { completionPercentage: true },
        })
      : Promise.resolve(null),
    studentId
      ? prisma.lessonCompletion.findMany({
          where: { studentId, lesson: { courseId: course.id } },
          select: { lessonId: true },
        })
      : Promise.resolve([]),
    loadCourseGate(studentId, course.id),
  ]);
  const progress = entry ? Number(entry.completionPercentage) : 0;
  const completedLessonIds = completionRows.map((row) => row.lessonId);
  return NextResponse.json({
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
    curriculum: course.lessons.map((lesson) => {
      const locked = gate.lockedLessonIds.has(lesson.id);
      return {
        id: lesson.id,
        title: lesson.titleAr,
        titleEn: lesson.titleEn,
        duration: "",
        type: "video",
        videoUrl: locked ? "" : lesson.videoUrl,
        locked,
        hasExam: gate.gatedLessonIds.has(lesson.id),
      };
    }),
    examLessonIds: [...gate.gatedLessonIds],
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
    progress,
    completedLessonIds,
  });
}