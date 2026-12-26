"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { hasQuestionQualityIssue } from "@/lib/question-quality";

export type MatnActionResult = { ok: true; id: string } | { ok: false; error: string };

// Shared rejection for stems that leak their answer (quoted wording, or a
// leading "هل ..." phrasing) — enforced on every manual/bulk quiz mutation.
const QUESTION_QUALITY_ERROR =
  "السؤال يكشف إجابةَه: لا تُكرَّر مفردات الإجابة داخل السؤال، ولا يبدأ السؤال بـ«هل» الإيحائي. أعِد صياغته كسؤال استذكاري أو تحليلي.";

const stageOrderSchema = z.preprocess(
  (val) => {
    if (val === "" || val === null || val === undefined) return undefined;
    const num = typeof val === "number" ? val : Number(val);
    return Number.isFinite(num) ? num : val;
  },
  z
    .number()
    .int("رقم المرحلة يجب أن يكون عددًا صحيحًا")
    .min(1, "رقم المرحلة يجب أن يكون 1 على الأقل")
    .max(999, "رقم المرحلة لا يمكن أن يتجاوز 999")
    .optional(),
);

const matnSchema = z.object({
  title: z.string().trim().min(3, "عنوان المتن قصير جدًا").max(200, "عنوان المتن طويل جدًا"),
  description: z.string().trim().max(20000, "نص المتن طويل جدًا").optional(),
  sortOrder: stageOrderSchema,
});

const questionTypes = ["write", "reorder", "fill_blank", "mcq", "voice"] as const;
export type MatnQuizType = (typeof questionTypes)[number];

// Optional per-type payload: e.g. the 4 choices of an "mcq" question.
const matnQuizOptionsSchema = z
  .array(z.string().trim().min(1, "الخيار فارغ").max(1000, "الخيار طويل جدًا"))
  .min(2, "اختر خيارين على الأقل")
  .max(8, "لا يمكن تجاوز 8 خيارات")
  .optional();

const lessonIndexSchema = z
  .number()
  .int("رقم الدرس يجب أن يكون عددًا صحيحًا")
  .min(0, "رقم الدرس غير صالح")
  .max(20, "رقم الدرس غير صالح")
  .nullable()
  .optional();

const matnQuizSchema = z.object({
  matnId: z.string().min(1, "المتن مطلوب"),
  question: z.string().trim().min(3, "نص السؤال قصير جدًا").max(500, "نص السؤال طويل جدًا"),
  correctAnswer: z.string().trim().min(1, "النص الصحيح مطلوب").max(4000, "النص الصحيح طويل جدًا"),
  type: z.enum(questionTypes).default("write"),
  options: matnQuizOptionsSchema,
  lessonIndex: lessonIndexSchema,
});

// Updates reuse the same field rules, minus the parent id (it comes as an argument).
const matnQuizUpdateSchema = matnQuizSchema.omit({ matnId: true });
const idSchema = z.string().trim().min(1, "المعرّف مطلوب");

const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

/** Prisma P2025: update/delete targeted a record that no longer exists. */
function isPrismaNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2025"
  );
}

/** Prisma P2003/P2014: a foreign key / required relation blocked the delete. */
function isForeignKeyBlocked(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = String((error as { code?: unknown }).code);
  return code === "P2003" || code === "P2014";
}

async function adminOrError(): Promise<string | null> {
  // Fresh DB role check on every mutation (same rule as the admin API routes).
  try {
    const { response } = await requireAdmin();
    return response ? "غير مصرح" : null;
  } catch (error) {
    console.error("ADMIN_CRUD_ERROR:", error);
    return "غير مصرح";
  }
}

function validationError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "بيانات غير صالحة";
}

/** Keep stage numbers contiguous (1..N) inside a transaction. */
async function normalizeStageOrderTx(
  tx: Prisma.TransactionClient,
  ordered: Array<{ id: string; sortOrder: number }>,
): Promise<void> {
  for (let i = 0; i < ordered.length; i += 1) {
    const expected = i + 1;
    if (ordered[i].sortOrder !== expected) {
      await tx.matn.update({
        where: { id: ordered[i].id },
        data: { sortOrder: expected },
        select: { id: true },
      });
    }
  }
}

export async function createMatn(input: {
  title: string;
  description?: string;
  sortOrder?: number;
}): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsed = matnSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: validationError(parsed.error) };

  try {
    const createdId = await prisma.$transaction(async (tx) => {
      const existing = await tx.matn.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });

      const targetPos =
        parsed.data.sortOrder !== undefined
          ? Math.min(Math.max(parsed.data.sortOrder, 1), existing.length + 1)
          : existing.length + 1;

      const matn = await tx.matn.create({
        data: {
          title: parsed.data.title,
          description: parsed.data.description?.length ? parsed.data.description : null,
          sortOrder: targetPos,
        },
        select: { id: true },
      });

      const nextOrder = [...existing];
      nextOrder.splice(targetPos - 1, 0, { id: matn.id, sortOrder: targetPos });
      await normalizeStageOrderTx(tx, nextOrder);
      return matn.id;
    }, TX_OPTIONS);

    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/mutoon/new");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    return { ok: true, id: createdId };
  } catch (error) {
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر إنشاء المتن، حاول مجددًا" };
  }
}

export async function createMatnQuiz(input: {
  matnId: string;
  question: string;
  correctAnswer: string;
  type?: MatnQuizType;
  options?: string[];
  lessonIndex?: number | null;
}): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsed = matnQuizSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: validationError(parsed.error) };
  if (hasQuestionQualityIssue(parsed.data.question, parsed.data.correctAnswer)) {
    return { ok: false, error: QUESTION_QUALITY_ERROR };
  }

  try {
    const matn = await prisma.matn.findUnique({
      where: { id: parsed.data.matnId },
      select: { id: true },
    });
    if (!matn) return { ok: false, error: "المتن غير موجود" };

    const quiz = await prisma.matnQuiz.create({
      data: {
        matnId: matn.id,
        question: parsed.data.question,
        correctAnswer: parsed.data.correctAnswer,
        type: parsed.data.type,
        options: parsed.data.options ?? Prisma.DbNull,
        lessonIndex: parsed.data.lessonIndex ?? null,
      },
      select: { id: true },
    });
    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${matn.id}`);
    return { ok: true, id: quiz.id };
  } catch (error) {
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر إنشاء السؤال، حاول مجددًا" };
  }
}

export async function updateMatn(
  id: string,
  data: { title: string; description?: string; sortOrder?: number },
): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: validationError(parsedId.error) };

  const parsed = matnSchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: validationError(parsed.error) };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.matn.findUnique({
        where: { id: parsedId.data },
        select: { id: true },
      });
      if (!existing) return "NOT_FOUND" as const;

      const description = parsed.data.description?.length ? parsed.data.description : null;

      if (parsed.data.sortOrder === undefined) {
        await tx.matn.update({
          where: { id: existing.id },
          data: { title: parsed.data.title, description },
          select: { id: true },
        });
        return existing.id;
      }

      const all = await tx.matn.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      const withoutCurrent = all.filter((item) => item.id !== existing.id);
      const targetPos = Math.min(Math.max(parsed.data.sortOrder, 1), withoutCurrent.length + 1);

      await tx.matn.update({
        where: { id: existing.id },
        data: { title: parsed.data.title, description, sortOrder: targetPos },
        select: { id: true },
      });

      const nextOrder = [...withoutCurrent];
      nextOrder.splice(targetPos - 1, 0, { id: existing.id, sortOrder: targetPos });
      await normalizeStageOrderTx(tx, nextOrder);
      return existing.id;
    }, TX_OPTIONS);

    if (result === "NOT_FOUND") return { ok: false, error: "المتن غير موجود" };

    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/mutoon/new");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${result}`);
    return { ok: true, id: result };
  } catch (error) {
    if (isPrismaNotFound(error)) return { ok: false, error: "المتن غير موجود" };
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر تحديث المتن، حاول مجددًا" };
  }
}

export async function moveMatnStage(
  id: string,
  direction: "up" | "down",
): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: validationError(parsedId.error) };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const all = await tx.matn.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      const idx = all.findIndex((item) => item.id === parsedId.data);
      if (idx === -1) return "NOT_FOUND" as const;

      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= all.length) {
        return parsedId.data;
      }

      const nextOrder = [...all];
      const temp = nextOrder[idx];
      nextOrder[idx] = nextOrder[targetIdx];
      nextOrder[targetIdx] = temp;

      await normalizeStageOrderTx(tx, nextOrder);
      return parsedId.data;
    }, TX_OPTIONS);

    if (result === "NOT_FOUND") return { ok: false, error: "المتن غير موجود" };

    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/mutoon/new");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${result}`);
    return { ok: true, id: result };
  } catch (error) {
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر تغيير ترتيب المرحلة، حاول مجددًا" };
  }
}

export async function deleteMatn(id: string): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: validationError(parsedId.error) };

  try {
    const existing = await prisma.matn.findUnique({
      where: { id: parsedId.data },
      select: { id: true },
    });
    if (!existing) return { ok: false, error: "المتن غير موجود" };

    // Atomic bulk delete + re-number remaining stages sequentially (1..N).
    await prisma.$transaction(async (tx) => {
      await tx.matnQuiz.deleteMany({ where: { matnId: existing.id } });
      await tx.matn.delete({ where: { id: existing.id } });
      const remaining = await tx.matn.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      await normalizeStageOrderTx(tx, remaining);
    }, TX_OPTIONS);

    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/mutoon/new");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${existing.id}`);
    return { ok: true, id: existing.id };
  } catch (error) {
    if (isPrismaNotFound(error)) return { ok: false, error: "المتن غير موجود" };
    if (isForeignKeyBlocked(error)) {
      console.error("ADMIN_CRUD_ERROR:", error);
      return {
        ok: false,
        error: "عذراً، تعذر حذف المتن: هناك بيانات مرتبطة تمنع الحذف حاليًا",
      };
    }
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "عذراً، تعذر حذف المتن" };
  }
}

export async function updateMatnQuiz(
  id: string,
  data: {
    question: string;
    correctAnswer: string;
    type?: MatnQuizType;
    options?: string[];
    lessonIndex?: number | null;
  },
): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: validationError(parsedId.error) };

  const parsed = matnQuizUpdateSchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: validationError(parsed.error) };
  if (hasQuestionQualityIssue(parsed.data.question, parsed.data.correctAnswer)) {
    return { ok: false, error: QUESTION_QUALITY_ERROR };
  }

  try {
    const existing = await prisma.matnQuiz.findUnique({
      where: { id: parsedId.data },
      select: { id: true, matnId: true },
    });
    if (!existing) return { ok: false, error: "السؤال غير موجود" };

    await prisma.matnQuiz.update({
      where: { id: existing.id },
      data: {
        question: parsed.data.question,
        correctAnswer: parsed.data.correctAnswer,
        type: parsed.data.type,
        options: parsed.data.options ?? Prisma.DbNull,
        ...(parsed.data.lessonIndex !== undefined
          ? { lessonIndex: parsed.data.lessonIndex }
          : {}),
      },
      select: { id: true },
    });
    revalidatePath("/admin/mutoon");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${existing.matnId}`);
    return { ok: true, id: existing.id };
  } catch (error) {
    if (isPrismaNotFound(error)) return { ok: false, error: "السؤال غير موجود" };
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر تحديث السؤال، حاول مجددًا" };
  }
}

export async function deleteMatnQuiz(id: string): Promise<MatnActionResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: validationError(parsedId.error) };

  try {
    const existing = await prisma.matnQuiz.findUnique({
      where: { id: parsedId.data },
      select: { id: true, matnId: true },
    });
    if (!existing) return { ok: false, error: "السؤال غير موجود" };

    await prisma.matnQuiz.delete({ where: { id: existing.id } });
    revalidatePath("/admin/mutoon");
    revalidatePath("/admin/matn");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${existing.matnId}`);
    return { ok: true, id: existing.id };
  } catch (error) {
    if (isPrismaNotFound(error)) return { ok: false, error: "السؤال غير موجود" };
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر حذف السؤال، حاول مجددًا" };
  }
}

// ---- Bulk save of AI-generated quizzes (admin, idempotent) ----

const saveQuizItemSchema = matnQuizSchema.omit({ matnId: true });
const saveQuizzesSchema = z.object({
  matnId: z.string().trim().min(1, "المتن مطلوب"),
  questions: z
    .array(saveQuizItemSchema)
    .min(1, "لا توجد أسئلة للحفظ")
    .max(20, "لا يمكن حفظ أكثر من 20 سؤالًا في مرة واحدة"),
});

export type SaveMatnQuizzesResult =
  | { ok: true; id: string; created: number; skipped: number }
  | { ok: false; error: string };

/** Same whitespace-tolerant key as the generate route (idempotent re-save). */
function quizSaveKey(type: string, question: string, answer: string): string {
  const norm = (value: string) => value.replace(/\s+/g, " ").trim();
  return `${type}|${norm(question)}|${norm(answer)}`;
}

export async function saveMatnQuizzes(input: {
  matnId: string;
  questions: Array<{
    question: string;
    correctAnswer: string;
    type?: MatnQuizType;
    options?: string[];
    lessonIndex?: number | null;
  }>;
}): Promise<SaveMatnQuizzesResult> {
  const forbidden = await adminOrError();
  if (forbidden) return { ok: false, error: forbidden };

  const parsed = saveQuizzesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: validationError(parsed.error) };
  // The generate route already repairs stems, but the admin can also save a
  // hand-edited payload — the gate must hold on this path too.
  const leaking = parsed.data.questions.findIndex((item) =>
    hasQuestionQualityIssue(item.question, item.correctAnswer),
  );
  if (leaking >= 0) {
    return { ok: false, error: `السؤال رقم ${leaking + 1}: ${QUESTION_QUALITY_ERROR}` };
  }

  try {
    const matn = await prisma.matn.findUnique({
      where: { id: parsed.data.matnId },
      select: { id: true },
    });
    if (!matn) return { ok: false, error: "المتن غير موجود" };

    // Idempotency: skip rows that already exist for this matn (same type +
    // whitespace-normalized question/answer), so re-saving is a no-op.
    const existing = await prisma.matnQuiz.findMany({
      where: { matnId: matn.id },
      select: { type: true, question: true, correctAnswer: true },
    });
    const keys = new Set(
      existing.map((row) => quizSaveKey(row.type, row.question, row.correctAnswer)),
    );
    const toCreate = parsed.data.questions.filter((item) => {
      const key = quizSaveKey(item.type, item.question, item.correctAnswer);
      if (keys.has(key)) return false;
      keys.add(key); // also dedupe within the payload itself
      return true;
    });

    if (toCreate.length > 0) {
      await prisma.matnQuiz.createMany({
        data: toCreate.map((item) => ({
          matnId: matn.id,
          question: item.question,
          correctAnswer: item.correctAnswer,
          type: item.type,
          // Options only make sense for mcq; other types always store NULL.
          options: item.type === "mcq" ? (item.options ?? Prisma.DbNull) : Prisma.DbNull,
          lessonIndex: item.lessonIndex ?? null,
        })),
      });
    }

    revalidatePath("/admin/mutoon");
    revalidatePath("/dashboard/mutoon");
    revalidatePath(`/dashboard/mutoon/${matn.id}`);
    return {
      ok: true,
      id: matn.id,
      created: toCreate.length,
      skipped: parsed.data.questions.length - toCreate.length,
    };
  } catch (error) {
    console.error("ADMIN_CRUD_ERROR:", error);
    return { ok: false, error: "تعذر حفظ الأسئلة، حاول مجددًا" };
  }
}