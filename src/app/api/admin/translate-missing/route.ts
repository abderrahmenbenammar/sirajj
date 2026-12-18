import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationContext,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type TableName =
  | "category"
  | "instructor"
  | "course"
  | "lesson"
  | "libraryItem"
  | "exam"
  | "examQuestion"
  | "examQuestionOption"
  | "faq";

type PendingTask = {
  key: string;
  table: TableName;
  id: string;
  field: string;
  text: string;
  context: TranslationContext;
};

async function collectPendingTasks(): Promise<{ tasks: PendingTask[]; counts: Record<TableName, number> }> {
  const [
    categories,
    instructors,
    courses,
    lessons,
    libraryItems,
    exams,
    questions,
    options,
    faqs,
  ] = await Promise.all([
    prisma.category.findMany({ select: { id: true, nameAr: true, nameEn: true } }),
    prisma.instructor.findMany({ select: { id: true, nameAr: true, nameEn: true } }),
    prisma.course.findMany({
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
    }),
    prisma.lesson.findMany({ select: { id: true, titleAr: true, titleEn: true } }),
    prisma.libraryItem.findMany({
      select: { id: true, titleAr: true, titleEn: true, descriptionAr: true, descriptionEn: true },
    }),
    prisma.exam.findMany({ select: { id: true, titleAr: true, titleEn: true } }),
    prisma.examQuestion.findMany({ select: { id: true, questionTextAr: true, questionTextEn: true } }),
    prisma.examQuestionOption.findMany({ select: { id: true, optionTextAr: true, optionTextEn: true } }),
    prisma.faq.findMany({
      select: { id: true, questionAr: true, questionEn: true, answerAr: true, answerEn: true },
    }),
  ]);

  const tasks: PendingTask[] = [];
  const counts: Record<TableName, number> = {
    category: 0,
    instructor: 0,
    course: 0,
    lesson: 0,
    libraryItem: 0,
    exam: 0,
    examQuestion: 0,
    examQuestionOption: 0,
    faq: 0,
  };

  const push = (table: TableName, id: string, field: string, ar: string | null, en: string | null, context: TranslationContext) => {
    if (ar && needsEnglishTranslation(ar, en)) {
      tasks.push({ key: `${table}:${id}:${field}`, table, id, field, text: ar, context });
      counts[table] += 1;
    }
  };

  for (const row of categories) push("category", row.id, "nameEn", row.nameAr, row.nameEn, "category_name");
  for (const row of instructors) push("instructor", row.id, "nameEn", row.nameAr, row.nameEn, "instructor_name");
  for (const row of courses) {
    push("course", row.id, "titleEn", row.titleAr, row.titleEn, "course_title");
    push("course", row.id, "shortDescriptionEn", row.shortDescriptionAr, row.shortDescriptionEn, "course_description");
    push("course", row.id, "curriculumEn", row.curriculumAr, row.curriculumEn, "course_curriculum");
    push("course", row.id, "instructorNameEn", row.instructorNameAr, row.instructorNameEn, "instructor_name");
  }
  for (const row of lessons) push("lesson", row.id, "titleEn", row.titleAr, row.titleEn, "lesson_title");
  for (const row of libraryItems) {
    push("libraryItem", row.id, "titleEn", row.titleAr, row.titleEn, "library_title");
    push("libraryItem", row.id, "descriptionEn", row.descriptionAr, row.descriptionEn, "library_description");
  }
  for (const row of exams) push("exam", row.id, "titleEn", row.titleAr, row.titleEn, "exam_title");
  for (const row of questions) push("examQuestion", row.id, "questionTextEn", row.questionTextAr, row.questionTextEn, "exam_question");
  for (const row of options) push("examQuestionOption", row.id, "optionTextEn", row.optionTextAr, row.optionTextEn, "exam_option");
  for (const row of faqs) {
    push("faq", row.id, "questionEn", row.questionAr, row.questionEn, "faq_question");
    push("faq", row.id, "answerEn", row.answerAr, row.answerEn, "faq_answer");
  }

  return { tasks, counts };
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { tasks, counts } = await collectPendingTasks();
  return NextResponse.json({ total: tasks.length, counts });
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const body = (await request.json().catch(() => ({}))) as { limit?: unknown };
  const requested = typeof body.limit === "number" && Number.isInteger(body.limit) ? body.limit : 25;
  const limit = Math.min(Math.max(requested, 1), 50);

  const { tasks } = await collectPendingTasks();
  if (tasks.length === 0) {
    return NextResponse.json({ translated: 0, failed: 0, remaining: 0, model: null });
  }

  const batch = tasks.slice(0, limit);
  const result = await translateBatchStrictArToEn(
    batch.map((task) => ({ key: task.key, text: task.text, context: task.context })),
  );

  const successKeys = new Set([...result.translatedKeys, ...result.skippedKeys]);
  const grouped = new Map<string, { table: TableName; id: string; data: Record<string, string> }>();

  for (const task of batch) {
    if (!successKeys.has(task.key)) continue;
    const translated = result.translations[task.key];
    if (!translated) continue;
    const groupKey = `${task.table}:${task.id}`;
    const current = grouped.get(groupKey) ?? { table: task.table, id: task.id, data: {} };
    current.data[task.field] = translated;
    grouped.set(groupKey, current);
  }

  for (const entry of grouped.values()) {
    switch (entry.table) {
      case "category":
        await prisma.category.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "instructor":
        await prisma.instructor.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "course":
        await prisma.course.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "lesson":
        await prisma.lesson.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "libraryItem":
        await prisma.libraryItem.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "exam":
        await prisma.exam.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "examQuestion":
        await prisma.examQuestion.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "examQuestionOption":
        await prisma.examQuestionOption.update({ where: { id: entry.id }, data: entry.data });
        break;
      case "faq":
        await prisma.faq.update({ where: { id: entry.id }, data: entry.data });
        break;
    }
  }

  const savedCount = batch.filter((task) => successKeys.has(task.key)).length;
  return NextResponse.json({
    translated: savedCount,
    failed: result.failedKeys.length,
    remaining: Math.max(0, tasks.length - savedCount),
    model: result.usedModel,
  });
}