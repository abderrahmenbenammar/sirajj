import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  needsEnglishTranslation,
  translateBatchStrictArToEn,
  type TranslationItem,
} from "@/lib/translate-ar-en";

export const maxDuration = 60;

type Context = { params: Promise<{ examId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUESTIONS = 50;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_POINTS = 100;
const MAX_ATTEMPTS = 50;

class QuestionEditError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type IncomingOption = {
  id?: unknown;
  optionTextAr?: unknown;
  optionTextEn?: unknown;
  isCorrect?: unknown;
};

type IncomingQuestion = {
  id?: unknown;
  questionTextAr?: unknown;
  questionTextEn?: unknown;
  points?: unknown;
  options?: unknown;
};

type SanitizedOption = {
  id: string | null;
  optionTextAr: string;
  optionTextEn: string | null;
  isCorrect: boolean;
};

type SanitizedQuestion = {
  id: string | null;
  questionTextAr: string;
  questionTextEn: string | null;
  points: number;
  options: SanitizedOption[];
};

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asOptionalUuid(value: unknown, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value !== "string" || !UUID_RE.test(value.trim())) {
    return { ok: false, error: `معرّف ${label} غير صالح.` };
  }
  return { ok: true, value: value.trim() };
}

export async function PUT(request: Request, { params }: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { examId } = await params;
  if (!UUID_RE.test(examId)) {
    return NextResponse.json({ error: "معرّف الاختبار غير صالح." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    titleAr?: unknown;
    passingScorePercentage?: unknown;
    maxAttempts?: unknown;
    regradeExistingAttempts?: unknown;
    questions?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "البيانات المرسلة غير صالحة." }, { status: 400 });
  }

  const hasTitle = body.titleAr !== undefined;
  const nextTitleAr = hasTitle ? asText(body.titleAr) : null;
  if (hasTitle && !nextTitleAr) {
    return NextResponse.json({ error: "عنوان الاختبار بالعربية مطلوب." }, { status: 400 });
  }

  const hasPassing = body.passingScorePercentage !== undefined;
  const nextPassing = hasPassing ? Number(body.passingScorePercentage) : undefined;
  if (hasPassing && (!Number.isInteger(nextPassing) || (nextPassing as number) < 0 || (nextPassing as number) > 100)) {
    return NextResponse.json({ error: "درجة النجاح يجب أن تكون عددًا صحيحًا بين 0 و 100." }, { status: 400 });
  }

  const hasMaxAttempts = body.maxAttempts !== undefined;
  const nextMaxAttempts = hasMaxAttempts ? Number(body.maxAttempts) : undefined;
  if (hasMaxAttempts && (!Number.isInteger(nextMaxAttempts) || (nextMaxAttempts as number) < 1 || (nextMaxAttempts as number) > MAX_ATTEMPTS)) {
    return NextResponse.json({ error: `الحد الأقصى للمحاولات يجب أن يكون بين 1 و ${MAX_ATTEMPTS}.` }, { status: 400 });
  }

  if (!Array.isArray(body.questions) || body.questions.length === 0) {
    return NextResponse.json({ error: "يجب أن يحتوي الاختبار على سؤال واحد على الأقل." }, { status: 400 });
  }
  if (body.questions.length > MAX_QUESTIONS) {
    return NextResponse.json({ error: `الحد الأقصى هو ${MAX_QUESTIONS} سؤالًا في الاختبار الواحد.` }, { status: 400 });
  }

  const seenQuestionIds = new Set<string>();
  const seenOptionIds = new Set<string>();
  const sanitized: SanitizedQuestion[] = [];

  for (let qi = 0; qi < body.questions.length; qi += 1) {
    const raw = body.questions[qi] as IncomingQuestion;
    const labelNum = qi + 1;

    const qIdCheck = asOptionalUuid(raw?.id, `السؤال ${labelNum}`);
    if (!qIdCheck.ok) {
      return NextResponse.json({ error: qIdCheck.error }, { status: 400 });
    }
    if (qIdCheck.value) {
      if (seenQuestionIds.has(qIdCheck.value)) {
        return NextResponse.json({ error: `تم تكرار معرّف السؤال ${labelNum}.` }, { status: 400 });
      }
      seenQuestionIds.add(qIdCheck.value);
    }

    const questionTextAr = asText(raw?.questionTextAr);
    if (!questionTextAr) {
      return NextResponse.json({ error: `نص السؤال ${labelNum} بالعربية مطلوب.` }, { status: 400 });
    }

    const points = Number(raw?.points);
    if (!Number.isInteger(points) || points < 1 || points > MAX_POINTS) {
      return NextResponse.json(
        { error: `درجة السؤال ${labelNum} يجب أن تكون عددًا صحيحًا بين 1 و ${MAX_POINTS}.` },
        { status: 400 }
      );
    }

    if (!Array.isArray(raw?.options) || raw.options.length < MIN_OPTIONS || raw.options.length > MAX_OPTIONS) {
      return NextResponse.json(
        { error: `السؤال ${labelNum} يجب أن يحتوي على ${MIN_OPTIONS} إلى ${MAX_OPTIONS} خيارات.` },
        { status: 400 }
      );
    }

    const options: SanitizedOption[] = [];
    let correctCount = 0;
    for (let oi = 0; oi < raw.options.length; oi += 1) {
      const rawOpt = raw.options[oi] as IncomingOption;
      const oIdCheck = asOptionalUuid(rawOpt?.id, `الخيار ${oi + 1} في السؤال ${labelNum}`);
      if (!oIdCheck.ok) {
        return NextResponse.json({ error: oIdCheck.error }, { status: 400 });
      }
      if (oIdCheck.value) {
        if (seenOptionIds.has(oIdCheck.value)) {
          return NextResponse.json({ error: `تم تكرار معرّف خيار داخل السؤال ${labelNum}.` }, { status: 400 });
        }
        seenOptionIds.add(oIdCheck.value);
      }

      const optionTextAr = asText(rawOpt?.optionTextAr);
      if (!optionTextAr) {
        return NextResponse.json(
          { error: `نص الخيار ${oi + 1} في السؤال ${labelNum} مطلوب.` },
          { status: 400 }
        );
      }
      const isCorrect = rawOpt?.isCorrect === true;
      if (isCorrect) correctCount += 1;
      options.push({
        id: oIdCheck.value,
        optionTextAr,
        optionTextEn: asText(rawOpt?.optionTextEn),
        isCorrect,
      });
    }

    if (correctCount !== 1) {
      return NextResponse.json(
        { error: `السؤال ${labelNum} يجب أن يحتوي على إجابة صحيحة واحدة فقط.` },
        { status: 400 }
      );
    }

    sanitized.push({
      id: qIdCheck.value,
      questionTextAr,
      questionTextEn: asText(raw?.questionTextEn),
      points,
      options,
    });
  }

  const regradeExistingAttempts = body.regradeExistingAttempts === true;

  const existingExam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      id: true,
      titleAr: true,
      titleEn: true,
      questions: {
        select: {
          id: true,
          questionTextAr: true,
          questionTextEn: true,
          orderIndex: true,
          options: {
            select: {
              id: true,
              optionTextAr: true,
              optionTextEn: true,
            },
          },
        },
      },
    },
  });

  if (!existingExam) {
    return NextResponse.json({ error: "الاختبار غير موجود." }, { status: 404 });
  }

  const existingQMap = new Map(existingExam.questions.map((q) => [q.id, q]));
  const existingOptMaps = new Map(
    existingExam.questions.map((q) => [q.id, new Map(q.options.map((o) => [o.id, o]))])
  );

  for (let qi = 0; qi < sanitized.length; qi += 1) {
    const q = sanitized[qi];
    if (q.id && !existingQMap.has(q.id)) {
      return NextResponse.json({ error: `السؤال ${qi + 1} غير مرتبط بهذا الاختبار.` }, { status: 400 });
    }
    const optMap = q.id ? existingOptMaps.get(q.id) : undefined;
    for (let oi = 0; oi < q.options.length; oi += 1) {
      const opt = q.options[oi];
      if (opt.id && (!optMap || !optMap.has(opt.id))) {
        return NextResponse.json(
          { error: `أحد خيارات السؤال ${qi + 1} غير مرتبط بهذا السؤال.` },
          { status: 400 }
        );
      }
    }
  }

  // Translate ONLY changed or missing English texts to keep edits fast.
  const toTranslate: TranslationItem[] = [];
  if (nextTitleAr) {
    if (nextTitleAr !== existingExam.titleAr || needsEnglishTranslation(nextTitleAr, existingExam.titleEn)) {
      toTranslate.push({ key: "titleEn", text: nextTitleAr, context: "exam_title" });
    }
  }

  sanitized.forEach((q, qi) => {
    const prevQ = q.id ? existingQMap.get(q.id) : undefined;
    const prevQEn = prevQ?.questionTextEn ?? q.questionTextEn;
    if (!prevQ) {
      if (needsEnglishTranslation(q.questionTextAr, q.questionTextEn)) {
        toTranslate.push({ key: `q_${qi}`, text: q.questionTextAr, context: "exam_question" });
      }
    } else if (q.questionTextAr !== prevQ.questionTextAr || needsEnglishTranslation(q.questionTextAr, prevQEn)) {
      toTranslate.push({ key: `q_${qi}`, text: q.questionTextAr, context: "exam_question" });
    }

    const optMap = q.id ? existingOptMaps.get(q.id) : undefined;
    q.options.forEach((opt, oi) => {
      const prevO = opt.id && optMap ? optMap.get(opt.id) : undefined;
      const prevOEn = prevO?.optionTextEn ?? opt.optionTextEn;
      if (!prevO) {
        if (needsEnglishTranslation(opt.optionTextAr, opt.optionTextEn)) {
          toTranslate.push({ key: `q_${qi}_o_${oi}`, text: opt.optionTextAr, context: "exam_option" });
        }
      } else if (opt.optionTextAr !== prevO.optionTextAr || needsEnglishTranslation(opt.optionTextAr, prevOEn)) {
        toTranslate.push({ key: `q_${qi}_o_${oi}`, text: opt.optionTextAr, context: "exam_option" });
      }
    });
  });

  let translatedMap: Record<string, string> = {};
  let translationFallbackCount = 0;
  if (toTranslate.length > 0) {
    try {
      const res = await translateBatchStrictArToEn(toTranslate);
      translatedMap = res.translations;
      translationFallbackCount = res.failedKeys.length;
    } catch (error) {
      console.error("[admin/exams/questions/put] translation failed", examId, error);
      translationFallbackCount = toTranslate.length;
    }
  }

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const currentQuestions = await tx.examQuestion.findMany({
          where: { examId },
          select: {
            id: true,
            questionTextAr: true,
            questionTextEn: true,
            orderIndex: true,
            options: {
              select: { id: true, optionTextAr: true, optionTextEn: true },
            },
          },
        });
        const txQMap = new Map(currentQuestions.map((q) => [q.id, q]));
        const txOptMaps = new Map(
          currentQuestions.map((q) => [q.id, new Map(q.options.map((o) => [o.id, o]))])
        );

        const incomingQIds = new Set(sanitized.map((q) => q.id).filter((v): v is string => Boolean(v)));
        const removedQuestionIds = currentQuestions.map((q) => q.id).filter((id) => !incomingQIds.has(id));

        const removedOptionIds: string[] = [];
        for (const q of sanitized) {
          if (!q.id || !txOptMaps.has(q.id)) continue;
          const keepIds = new Set(q.options.map((o) => o.id).filter((v): v is string => Boolean(v)));
          const currentOpts = txOptMaps.get(q.id)!;
          for (const optId of currentOpts.keys()) {
            if (!keepIds.has(optId)) removedOptionIds.push(optId);
          }
        }

        if (removedQuestionIds.length > 0) {
          const usedQAnswers = await tx.examAttemptAnswer.count({
            where: { questionId: { in: removedQuestionIds } },
          });
          if (usedQAnswers > 0) {
            throw new QuestionEditError(
              409,
              "تعذر حذف سؤال مرتبط بإجابات طلاب مسجّلة. يمكنك تعديل نص السؤال أو درجاته أو خياراته بدلًا من حذفه."
            );
          }
        }

        if (removedOptionIds.length > 0) {
          const usedOptAnswers = await tx.examAttemptAnswer.count({
            where: { selectedOptionId: { in: removedOptionIds } },
          });
          if (usedOptAnswers > 0) {
            throw new QuestionEditError(
              409,
              "تعذر حذف خيار اختاره طلاب سابقًا. يمكنك تعديل نص الخيار أو تغيير الإجابة الصحيحة بدلًا من حذفه."
            );
          }
        }

        // Shift surviving questions above any current orderIndex to avoid unique(examId, orderIndex) conflicts.
        const maxOrder = currentQuestions.reduce((m, q) => Math.max(m, q.orderIndex), 0);
        const tempOffset = Math.max(maxOrder, sanitized.length) + 1000;

        for (let qi = 0; qi < sanitized.length; qi += 1) {
          const q = sanitized[qi];
          if (q.id && txQMap.has(q.id)) {
            await tx.examQuestion.update({
              where: { id: q.id },
              data: { orderIndex: tempOffset + qi },
            });
          }
        }

        if (removedQuestionIds.length > 0) {
          await tx.examQuestion.deleteMany({
            where: { examId, id: { in: removedQuestionIds } },
          });
        }

        if (removedOptionIds.length > 0) {
          await tx.examQuestionOption.deleteMany({
            where: { id: { in: removedOptionIds } },
          });
        }

        for (let qi = 0; qi < sanitized.length; qi += 1) {
          const q = sanitized[qi];
          const prevQ = q.id ? txQMap.get(q.id) : undefined;
          const nextQEn =
            translatedMap[`q_${qi}`] ??
            (prevQ && q.questionTextAr === prevQ.questionTextAr ? prevQ.questionTextEn : null) ??
            q.questionTextEn ??
            q.questionTextAr;

          if (q.id && prevQ) {
            await tx.examQuestion.update({
              where: { id: q.id },
              data: {
                questionTextAr: q.questionTextAr,
                questionTextEn: nextQEn,
                points: q.points,
                orderIndex: qi,
              },
            });

            const txOptMap = txOptMaps.get(q.id)!;
            const newOpts: Array<{
              questionId: string;
              optionTextAr: string;
              optionTextEn: string;
              isCorrect: boolean;
            }> = [];

            for (let oi = 0; oi < q.options.length; oi += 1) {
              const opt = q.options[oi];
              const prevO = opt.id ? txOptMap.get(opt.id) : undefined;
              const nextOEn =
                translatedMap[`q_${qi}_o_${oi}`] ??
                (prevO && opt.optionTextAr === prevO.optionTextAr ? prevO.optionTextEn : null) ??
                opt.optionTextEn ??
                opt.optionTextAr;

              if (opt.id && prevO) {
                await tx.examQuestionOption.update({
                  where: { id: opt.id },
                  data: {
                    optionTextAr: opt.optionTextAr,
                    optionTextEn: nextOEn,
                    isCorrect: opt.isCorrect,
                  },
                });
              } else {
                newOpts.push({
                  questionId: q.id,
                  optionTextAr: opt.optionTextAr,
                  optionTextEn: nextOEn,
                  isCorrect: opt.isCorrect,
                });
              }
            }

            if (newOpts.length > 0) {
              await tx.examQuestionOption.createMany({ data: newOpts });
            }
          } else {
            const createdQ = await tx.examQuestion.create({
              data: {
                examId,
                questionTextAr: q.questionTextAr,
                questionTextEn: nextQEn,
                points: q.points,
                orderIndex: qi,
              },
            });

            await tx.examQuestionOption.createMany({
              data: q.options.map((opt, oi) => ({
                questionId: createdQ.id,
                optionTextAr: opt.optionTextAr,
                optionTextEn: translatedMap[`q_${qi}_o_${oi}`] ?? opt.optionTextEn ?? opt.optionTextAr,
                isCorrect: opt.isCorrect,
              })),
            });
          }
        }

        if (nextTitleAr || hasPassing || hasMaxAttempts) {
          const nextTitleEn = nextTitleAr
            ? translatedMap.titleEn ??
              (nextTitleAr === existingExam.titleAr ? existingExam.titleEn : nextTitleAr)
            : undefined;
          await tx.exam.update({
            where: { id: examId },
            data: {
              titleAr: nextTitleAr ?? undefined,
              titleEn: nextTitleEn,
              passingScorePercentage: hasPassing ? nextPassing : undefined,
              maxAttempts: hasMaxAttempts ? nextMaxAttempts : undefined,
            },
          });
        }

        let regradedAttemptsCount = 0;
        if (regradeExistingAttempts) {
          const allQuestions = await tx.examQuestion.findMany({
            where: { examId },
            select: { id: true, points: true },
          });
          const totalPoints = allQuestions.reduce((sum, q) => sum + q.points, 0);
          const pointsById = new Map(allQuestions.map((q) => [q.id, q.points]));

          const completedAttempts = await tx.examAttempt.findMany({
            where: { examId, status: "completed" },
            include: {
              answers: {
                include: { selectedOption: { select: { isCorrect: true } } },
              },
            },
          });

          const toTrueIds: string[] = [];
          const toFalseIds: string[] = [];

          for (const attempt of completedAttempts) {
            let earnedPoints = 0;
            for (const answer of attempt.answers) {
              const correct = answer.selectedOption.isCorrect;
              if (correct) {
                earnedPoints += pointsById.get(answer.questionId) ?? 0;
              }
              if (answer.isCorrect !== correct) {
                if (correct) toTrueIds.push(answer.id);
                else toFalseIds.push(answer.id);
              }
            }
            const scorePercentage =
              totalPoints === 0 ? 0 : Math.round((earnedPoints / totalPoints) * 10000) / 100;
            if (
              Number(attempt.score) !== earnedPoints ||
              Number(attempt.scorePercentage) !== scorePercentage
            ) {
              await tx.examAttempt.update({
                where: { id: attempt.id },
                data: { score: earnedPoints, scorePercentage },
              });
              regradedAttemptsCount += 1;
            }
          }

          if (toTrueIds.length > 0) {
            await tx.examAttemptAnswer.updateMany({
              where: { id: { in: toTrueIds } },
              data: { isCorrect: true },
            });
          }
          if (toFalseIds.length > 0) {
            await tx.examAttemptAnswer.updateMany({
              where: { id: { in: toFalseIds } },
              data: { isCorrect: false },
            });
          }
        }

        const [updatedExam, attemptsCount, completedAttemptsCount] = await Promise.all([
          tx.exam.findUniqueOrThrow({
            where: { id: examId },
            include: {
              course: { select: { id: true, titleAr: true } },
              lesson: { select: { id: true, titleAr: true, titleEn: true } },
              questions: {
                include: {
                  options: {
                    orderBy: { createdAt: "asc" },
                    include: { _count: { select: { selectedInAnswers: true } } },
                  },
                  _count: { select: { answers: true } },
                },
                orderBy: { orderIndex: "asc" },
              },
              aiSource: {
                select: { sourceMode: true, transcriptText: true, focusInstructions: true, updatedAt: true },
              },
              sourceFiles: { orderBy: { createdAt: "desc" } },
            },
          }),
          tx.examAttempt.count({ where: { examId } }),
          tx.examAttempt.count({ where: { examId, status: "completed" } }),
        ]);

        return {
          exam: {
            ...updatedExam,
            attemptsCount,
            completedAttemptsCount,
          },
          regradedAttemptsCount,
        };
      },
      { maxWait: 15000, timeout: 30000 }
    );

    const headers =
      translationFallbackCount > 0 ? { "X-Siraj-Translation-Fallback": "true" } : undefined;
    return NextResponse.json(
      {
        exam: result.exam,
        regradedAttemptsCount: result.regradedAttemptsCount,
        translationFallbackCount,
      },
      { headers }
    );
  } catch (error) {
    if (error instanceof QuestionEditError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { error: "حدث تعارض أثناء إعادة ترتيب الأسئلة. حدّث الصفحة وحاول مجددًا." },
        { status: 409 }
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json(
        { error: "تعذر حذف عنصر مرتبط بإجابات طلاب مسجّلة." },
        { status: 409 }
      );
    }
    console.error("[admin/exams/questions/put] failed", examId, error);
    return NextResponse.json({ error: "تعذر حفظ تعديلات الاختبار حاليًا." }, { status: 500 });
  }
}
