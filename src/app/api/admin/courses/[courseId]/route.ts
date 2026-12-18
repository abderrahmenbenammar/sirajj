import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { deleteCourseWithDependencies } from "@/lib/delete-course";
import { isCoursePath } from "@/lib/course-paths";
import { normalizeLibraryItemIds, libraryItemsExist } from "@/lib/course-references";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationContext,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ courseId: string }> };

function patchField(body: Record<string, unknown>, key: string): string | null | undefined {
  if (!(key in body)) return undefined;
  const value = body[key];
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { courseId } = await params;
  if (!UUID_RE.test(courseId)) return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });
  const body = (await request.json()) as Record<string, unknown>;

  const updates: Record<string, string | number | null> = {};

  const coverImageUrl = patchField(body, "coverImageUrl");
  if (coverImageUrl) updates.coverImageUrl = coverImageUrl;
  const path = patchField(body, "path");
  if (path !== undefined) {
    if (!isCoursePath(path)) return NextResponse.json({ error: "مسار غير صالح" }, { status: 400 });
    updates.path = path;
  }
  const instructorId = patchField(body, "instructorId");
  if (instructorId !== undefined) {
    if (instructorId) {
      if (!UUID_RE.test(instructorId)) return NextResponse.json({ error: "المدرّس غير موجود" }, { status: 400 });
      const exists = await prisma.instructor.findUnique({ where: { id: instructorId }, select: { id: true } });
      if (!exists) return NextResponse.json({ error: "المدرّس غير موجود" }, { status: 400 });
    }
    updates.instructorId = instructorId;
  }
  if ("durationSeconds" in body) {
    const raw = body.durationSeconds;
    if (raw === null || raw === undefined || raw === "") {
      updates.durationSeconds = null;
    } else if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
      return NextResponse.json({ error: "مدة الدورة غير صحيحة" }, { status: 400 });
    } else {
      updates.durationSeconds = raw === 0 ? null : raw;
    }
  }

  const libraryItemIds = body.libraryItemIds === undefined ? undefined : normalizeLibraryItemIds(body.libraryItemIds);
  if (libraryItemIds === null) {
    return NextResponse.json({ error: "معرفات المراجع غير صحيحة" }, { status: 400 });
  }

  const textKeys = [
    "titleAr", "titleEn",
    "shortDescriptionAr", "shortDescriptionEn",
    "curriculumAr", "curriculumEn",
    "instructorNameAr", "instructorNameEn",
  ] as const;
  const hasAnyTextKey = textKeys.some((key) => key in body);

  if (!hasAnyTextKey && Object.keys(updates).length === 0 && libraryItemIds === undefined) {
    return NextResponse.json({ error: "لا توجد حقول قابلة للتعديل" }, { status: 400 });
  }

  const existing = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      titleAr: true,
      titleEn: true,
      shortDescriptionAr: true,
      shortDescriptionEn: true,
      curriculumAr: true,
      curriculumEn: true,
      instructorNameAr: true,
      instructorNameEn: true,
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });
  }

  if (libraryItemIds !== undefined && !(await libraryItemsExist(prisma, libraryItemIds))) {
    return NextResponse.json({ error: "أحد عناصر المكتبة المختارة غير موجود" }, { status: 400 });
  }

  const pending: TranslationItem[] = [];
  const changedArKeys = new Set<string>();

  const titleAr = patchField(body, "titleAr");
  const explicitTitleEn = patchField(body, "titleEn");
  if (titleAr !== undefined && titleAr) {
    updates.titleAr = titleAr;
    if (explicitTitleEn && !needsEnglishTranslation(titleAr, explicitTitleEn)) {
      updates.titleEn = explicitTitleEn;
    } else if (titleAr !== existing.titleAr || needsEnglishTranslation(titleAr, existing.titleEn)) {
      pending.push({ key: "titleEn", text: titleAr, context: "course_title" });
      if (titleAr !== existing.titleAr) changedArKeys.add("titleEn");
    }
  } else if (explicitTitleEn) {
    updates.titleEn = explicitTitleEn;
  }

  const nullablePairs: {
    arKey: "shortDescriptionAr" | "curriculumAr" | "instructorNameAr";
    enKey: "shortDescriptionEn" | "curriculumEn" | "instructorNameEn";
    context: TranslationContext;
  }[] = [
    { arKey: "shortDescriptionAr", enKey: "shortDescriptionEn", context: "course_description" },
    { arKey: "curriculumAr", enKey: "curriculumEn", context: "course_curriculum" },
    { arKey: "instructorNameAr", enKey: "instructorNameEn", context: "instructor_name" },
  ];

  for (const { arKey, enKey, context } of nullablePairs) {
    const arVal = patchField(body, arKey);
    const explicitEn = patchField(body, enKey);

    if (arVal === null) {
      updates[arKey] = null;
      if (explicitEn) {
        updates[enKey] = explicitEn;
      } else {
        updates[enKey] = null;
      }
    } else if (typeof arVal === "string") {
      updates[arKey] = arVal;
      if (explicitEn && !needsEnglishTranslation(arVal, explicitEn)) {
        updates[enKey] = explicitEn;
      } else if (arVal !== existing[arKey] || needsEnglishTranslation(arVal, existing[enKey])) {
        pending.push({ key: enKey, text: arVal, context });
        if (arVal !== existing[arKey]) changedArKeys.add(enKey);
      }
    } else if (explicitEn !== undefined) {
      if (explicitEn !== null || !existing[arKey]) {
        updates[enKey] = explicitEn;
      }
    }
  }

  let fallback = false;
  if (pending.length > 0) {
    const result = await translateBatchStrictArToEn(pending);
    fallback = result.failedKeys.length > 0;
    for (const item of pending) {
      if (result.translatedKeys.includes(item.key) || result.skippedKeys.includes(item.key)) {
        updates[item.key] = result.translations[item.key];
      } else if (changedArKeys.has(item.key)) {
        updates[item.key] = result.translations[item.key];
      }
    }
  }

  if (Object.keys(updates).length === 0 && libraryItemIds === undefined) {
    return NextResponse.json({ error: "لا توجد حقول قابلة للتعديل" }, { status: 400 });
  }

  const course = await prisma.$transaction(async (tx) => {
    const updated = Object.keys(updates).length > 0
      ? await tx.course.update({ where: { id: courseId }, data: updates })
      : await tx.course.findUniqueOrThrow({ where: { id: courseId } });
    if (libraryItemIds !== undefined) {
      await tx.courseLibraryReference.deleteMany({ where: { courseId } });
      if (libraryItemIds.length > 0) {
        await tx.courseLibraryReference.createMany({
          data: libraryItemIds.map((libraryItemId, orderIndex) => ({ courseId, libraryItemId, orderIndex })),
        });
      }
    }
    return updated;
  });
  const headers = fallback ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
  return NextResponse.json(course, { headers });
}

export async function DELETE(_request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { courseId } = await params;
  if (!UUID_RE.test(courseId)) return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, titleAr: true },
  });
  if (!course) return NextResponse.json({ error: "الدورة غير موجودة" }, { status: 404 });

  try {
    await prisma.$transaction(async (tx) => {
      await deleteCourseWithDependencies(tx, courseId);
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[admin/courses/delete] failed", courseId, error);
    return NextResponse.json(
      { error: "تعذر حذف الدورة بسبب خطأ في قاعدة البيانات — راجع سجلات الخادم" },
      { status: 500 }
    );
  }
}