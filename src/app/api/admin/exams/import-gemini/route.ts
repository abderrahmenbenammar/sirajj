import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { generateObject, zodSchema } from "ai";
import { createGoogle } from "@ai-sdk/google";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { fetchGeminiShareTranscript, GeminiShareError } from "@/lib/gemini-share";
import { isTrueFalsePair, pointsForDifficulty, type ExamPointsMode } from "@/lib/ai-exam-generator";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_QUESTIONS = 50;
const MAX_RAW_CHARS = 80_000;
const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"];

const requestSchema = z.object({
  url: z.string().trim().max(1000).optional(),
  rawText: z.string().trim().max(MAX_RAW_CHARS).optional(),
  action: z.enum(["parse", "transcript"]).optional().default("parse"),
  applyPointsSettings: z.boolean().optional().default(false),
  pointsMode: z.enum(["uniform", "by_difficulty"]).optional().default("uniform"),
  defaultPoints: z.number().int().min(1).max(20).optional().default(1),
  includeExplanation: z.boolean().optional().default(true),
  generateEnglish: z.boolean().optional().default(false),
  suggestTitle: z.boolean().optional().default(true),
});

const parsedExamSchema = z.object({
  detectedTitleAr: z.string().optional(),
  detectedTitleEn: z.string().optional(),
  warnings: z.array(z.string()).optional(),
  questions: z.array(
    z.object({
      questionTextAr: z.string(),
      questionTextEn: z.string().optional(),
      kind: z.enum(["mcq", "true_false"]).optional(),
      difficulty: z.enum(["easy", "medium", "hard"]).optional(),
      points: z.number().optional(),
      options: z.array(z.string()),
      optionsEn: z.array(z.string()).optional(),
      correctIndex: z.number(),
      explanation: z.string().optional(),
    })
  ),
});

export interface ImportedQuestionItem {
  id: string;
  questionTextAr: string;
  questionTextEn: string;
  kind: "mcq" | "true_false";
  difficulty: "easy" | "medium" | "hard";
  points: number;
  explanation: string;
  qualityWarning: boolean;
  options: Array<{ id: string; optionTextAr: string; optionTextEn: string; isCorrect: boolean }>;
  needsCorrectAnswer: boolean;
}

type RawParsedQuestion = {
  questionTextAr: string;
  questionTextEn?: string;
  kind?: "mcq" | "true_false";
  difficulty?: "easy" | "medium" | "hard";
  points?: number;
  options: string[];
  optionsEn?: string[];
  correctIndex: number;
  explanation?: string;
};

type SanitizeOptions = {
  applyPointsSettings: boolean;
  pointsMode: ExamPointsMode;
  defaultPoints: number;
  includeExplanation: boolean;
};

function sanitizeDifficulty(value: unknown): "easy" | "medium" | "hard" {
  if (value === "easy" || value === "medium" || value === "hard") return value;
  return "medium";
}

function sanitizeQuestions(
  rawQuestions: RawParsedQuestion[],
  opts: SanitizeOptions
): { questions: ImportedQuestionItem[]; missingAnswerCount: number } {
  const questions: ImportedQuestionItem[] = [];
  let missingAnswerCount = 0;

  for (const raw of rawQuestions) {
    const questionTextAr = raw.questionTextAr.trim().slice(0, 1000);
    if (questionTextAr.length < 2) continue;

    const optionsAr: string[] = [];
    const optionsEn: string[] = [];
    let mappedCorrect = -1;
    const rawCorrect = Number.isFinite(raw.correctIndex) ? Math.round(raw.correctIndex) : -1;

    raw.options.forEach((opt, idx) => {
      const cleaned = opt.trim().slice(0, 600);
      if (!cleaned) return;
      if (idx === rawCorrect) mappedCorrect = optionsAr.length;
      optionsAr.push(cleaned);
      const enVal = Array.isArray(raw.optionsEn) && typeof raw.optionsEn[idx] === "string"
        ? raw.optionsEn[idx].trim().slice(0, 600)
        : "";
      optionsEn.push(enVal);
    });

    if (optionsAr.length < 2) continue;

    const slicedAr = optionsAr.slice(0, 8);
    const slicedEn = optionsEn.slice(0, 8);
    const needsCorrectAnswer = mappedCorrect < 0 || mappedCorrect >= slicedAr.length;
    if (needsCorrectAnswer) missingAnswerCount += 1;

    const difficulty = sanitizeDifficulty(raw.difficulty);
    const detectedKind: "mcq" | "true_false" =
      raw.kind === "true_false" || isTrueFalsePair(slicedAr.map((t) => ({ optionTextAr: t })))
        ? "true_false"
        : "mcq";

    let points: number;
    if (opts.applyPointsSettings) {
      points = pointsForDifficulty(difficulty, opts.pointsMode, opts.defaultPoints);
    } else if (typeof raw.points === "number" && Number.isFinite(raw.points)) {
      const rounded = Math.round(raw.points);
      points = rounded >= 1 && rounded <= 100 ? rounded : opts.defaultPoints;
    } else {
      points = opts.defaultPoints;
    }

    const explanation = opts.includeExplanation && typeof raw.explanation === "string"
      ? raw.explanation.trim().slice(0, 600)
      : "";

    questions.push({
      id: `imp_${randomUUID().slice(0, 8)}`,
      questionTextAr,
      questionTextEn: typeof raw.questionTextEn === "string" ? raw.questionTextEn.trim().slice(0, 1000) : "",
      kind: detectedKind,
      difficulty,
      points,
      explanation,
      qualityWarning: false,
      options: slicedAr.map((text, idx) => ({
        id: `opt_${randomUUID().slice(0, 8)}`,
        optionTextAr: text,
        optionTextEn: slicedEn[idx] ?? "",
        isCorrect: !needsCorrectAnswer && idx === mappedCorrect,
      })),
      needsCorrectAnswer,
    });

    if (questions.length >= MAX_QUESTIONS) break;
  }

  return { questions, missingAnswerCount };
}

function tryFastParseJson(
  rawText: string,
  sanitizeOpts: SanitizeOptions
): {
  detectedTitleAr?: string;
  detectedTitleEn?: string;
  questions: ImportedQuestionItem[];
  missingAnswerCount: number;
} | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (!candidate.startsWith("{") && !candidate.startsWith("[")) return null;

  let data: unknown;
  try {
    data = JSON.parse(candidate);
  } catch {
    return null;
  }

  let titleAr: string | undefined;
  let titleEn: string | undefined;
  let arr: unknown;
  if (Array.isArray(data)) {
    arr = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (typeof obj.titleAr === "string") titleAr = obj.titleAr.trim();
    else if (typeof obj.suggestedTitleAr === "string") titleAr = obj.suggestedTitleAr.trim();
    else if (typeof obj.title === "string") titleAr = obj.title.trim();
    else if (typeof obj.detectedTitleAr === "string") titleAr = obj.detectedTitleAr.trim();

    if (typeof obj.titleEn === "string") titleEn = obj.titleEn.trim();
    else if (typeof obj.suggestedTitleEn === "string") titleEn = obj.suggestedTitleEn.trim();
    else if (typeof obj.detectedTitleEn === "string") titleEn = obj.detectedTitleEn.trim();

    arr = obj.questions;
  }

  if (!Array.isArray(arr) || arr.length === 0) return null;

  const normalized: RawParsedQuestion[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const qText =
      typeof row.questionTextAr === "string"
        ? row.questionTextAr
        : typeof row.question === "string"
          ? row.question
          : typeof row.questionAr === "string"
            ? row.questionAr
            : "";
    if (!qText.trim() || !Array.isArray(row.options)) return null;

    const optsAr: string[] = [];
    const optsEn: string[] = [];
    let correctIdx = typeof row.correctIndex === "number" ? row.correctIndex : -1;
    const rawOptsEn = Array.isArray(row.optionsEn) ? row.optionsEn : [];

    row.options.forEach((opt, idx) => {
      if (typeof opt === "string") {
        optsAr.push(opt);
        optsEn.push(typeof rawOptsEn[idx] === "string" ? rawOptsEn[idx] : "");
      } else if (opt && typeof opt === "object") {
        const o = opt as Record<string, unknown>;
        const t =
          typeof o.optionTextAr === "string"
            ? o.optionTextAr
            : typeof o.textAr === "string"
              ? o.textAr
              : typeof o.text === "string"
                ? o.text
                : "";
        const tEn =
          typeof o.optionTextEn === "string"
            ? o.optionTextEn
            : typeof o.textEn === "string"
              ? o.textEn
              : typeof rawOptsEn[idx] === "string"
                ? rawOptsEn[idx]
                : "";
        if (o.isCorrect === true && correctIdx === -1) correctIdx = idx;
        optsAr.push(t);
        optsEn.push(tEn);
      }
    });

    const rawKind = row.kind === "true_false" || row.kind === "mcq" ? row.kind : undefined;
    const rawDiff =
      row.difficulty === "easy" || row.difficulty === "medium" || row.difficulty === "hard"
        ? row.difficulty
        : undefined;

    normalized.push({
      questionTextAr: qText,
      questionTextEn:
        typeof row.questionTextEn === "string"
          ? row.questionTextEn
          : typeof row.questionEn === "string"
            ? row.questionEn
            : undefined,
      kind: rawKind,
      difficulty: rawDiff,
      points: typeof row.points === "number" ? row.points : undefined,
      options: optsAr,
      optionsEn: optsEn,
      correctIndex: correctIdx,
      explanation: typeof row.explanation === "string" ? row.explanation : undefined,
    });
  }

  const { questions, missingAnswerCount } = sanitizeQuestions(normalized, sanitizeOpts);
  if (questions.length === 0) return null;
  return { detectedTitleAr: titleAr, detectedTitleEn: titleEn, questions, missingAnswerCount };
}

function getModelChain(): string[] {
  const override = (process.env.GENERATE_LESSON_EXAM_MODEL_CHAIN || process.env.GENERATE_MATN_QUIZZES_MODEL_CHAIN || "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return override.length > 0 ? override : DEFAULT_MODELS;
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const body = await request.json().catch(() => ({}));
  const parsedBody = requestSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ error: "البيانات المرسلة غير صالحة." }, { status: 400 });
  }

  const {
    url,
    rawText,
    action,
    applyPointsSettings,
    pointsMode,
    defaultPoints,
    includeExplanation,
    generateEnglish,
    suggestTitle,
  } = parsedBody.data;

  if (action === "transcript") {
    if (!url) {
      return NextResponse.json({ error: "أدخل رابط مشاركة Gemini أولًا." }, { status: 400 });
    }
    try {
      const fetched = await fetchGeminiShareTranscript(url);
      return NextResponse.json({
        source: "link",
        transcriptText: fetched.text,
      });
    } catch (error) {
      if (error instanceof GeminiShareError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.code === "INVALID_URL" ? 400 : 422 }
        );
      }
      return NextResponse.json(
        { error: "تعذر جلب الرابط. جرّب لصق نص الاختبار مباشرة.", code: "FETCH_FAILED" },
        { status: 422 }
      );
    }
  }

  if (!url && !rawText) {
    return NextResponse.json({ error: "أدخل رابط محادثة Gemini أو الصق نص الاختبار." }, { status: 400 });
  }

  const source: "link" | "paste" = rawText ? "paste" : "link";
  let sourceText = rawText ?? "";

  if (source === "link" && url) {
    try {
      const fetched = await fetchGeminiShareTranscript(url);
      sourceText = fetched.text;
    } catch (error) {
      if (error instanceof GeminiShareError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.code === "INVALID_URL" ? 400 : 422 }
        );
      }
      return NextResponse.json(
        { error: "تعذر جلب الرابط. جرّب لصق نص الاختبار مباشرة.", code: "FETCH_FAILED" },
        { status: 422 }
      );
    }
  }

  const sanitizeOpts: SanitizeOptions = {
    applyPointsSettings,
    pointsMode,
    defaultPoints,
    includeExplanation,
  };

  // Fast path: pasted clean JSON requires zero AI call
  const fastResult = tryFastParseJson(sourceText, sanitizeOpts);
  if (fastResult) {
    const warnings: string[] = [];
    if (fastResult.missingAnswerCount > 0) {
      warnings.push(`يوجد ${fastResult.missingAnswerCount} سؤال بدون إجابة صحيحة محددة — اخترها يدويًا قبل الحفظ.`);
    }
    const titleAr = suggestTitle ? (fastResult.detectedTitleAr ?? "") : "";
    const titleEn = suggestTitle ? (fastResult.detectedTitleEn ?? "") : "";
    return NextResponse.json({
      source,
      parser: "json",
      detectedTitleAr: titleAr,
      suggestedTitleAr: titleAr || null,
      suggestedTitleEn: titleEn || null,
      transcriptText: source === "link" ? sourceText : "",
      warnings,
      questions: fastResult.questions,
    });
  }

  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "").trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "مفتاح Gemini API غير مضبوط في الخادم. يمكنك استخدام صيغة JSON أو ضبط GEMINI_API_KEY." },
      { status: 500 }
    );
  }

  const googleProvider = createGoogle({ apiKey });
  const modelChain = getModelChain();
  const clipped = sourceText.slice(0, 50_000);
  const deadline = Date.now() + 50_000;

  const systemLines = [
    "أنت مستخرج دقيق لأسئلة الاختبارات من محادثات Gemini باللغة العربية.",
    "مهمتك استخراج الأسئلة الفعلية وخياراتها وإجابتها الصحيحة من نص الاختبار كما وردت تمامًا دون اختراع أسئلة جديدة.",
    "القواعد الصارمة:",
    "1. تجاهل رسائل التعليمات الخاصة بالمستخدم ومقدمات وخواتيم المساعد.",
    "2. إذا وُجدت أكثر من نسخة للاختبار في المحادثة فاعتمد أحدث نسخة مكتملة فقط.",
    "3. أزل ترقيم الأسئلة من بداية نص السؤال (مثل '1-' أو 'السؤال 1:') وأزل حروف الخيارات من بداية كل خيار (مثل 'أ)' أو 'ب.' أو 'A)').",
    "4. لأسئلة الصح والخطأ ضع الخيارين ['صح', 'خطأ'] واضبط kind: 'true_false' وحدد correctIndex بدقة (0 لصح و1 لخطأ)، وللاختيار من متعدد اضبط kind: 'mcq'.",
    "5. ابحث عن الإجابة الصحيحة سواء كانت بجانب السؤال (مثل ✅ أو نص عريض أو 'الإجابة الصحيحة:') أو في مفتاح الإجابات أسفل المحادثة.",
    "6. لا تخمّن الإجابة الصحيحة أبدًا إذا لم تُذكر في النص: في هذه الحالة ضع correctIndex: -1 وأضف ملاحظة مختصرة في warnings.",
    "7. قدّر مستوى الصعوبة لكل سؤال في difficulty ('easy' أو 'medium' أو 'hard') إن لم يُذكر صراحةً.",
    `8. ضع الدرجة المكتوبة لكل سؤال إن وُجدت، وإلا ${defaultPoints}.`,
    suggestTitle
      ? "9. استخرج عنوان الاختبار الواضح إن وُجد أو اقترح عنوانًا عربيًا مختصرًا يعكس الموضوع في detectedTitleAr."
      : "9. اترك detectedTitleAr فارغًا.",
    includeExplanation
      ? "10. إذا ورد تعليل أو شرح للإجابة الصحيحة في المحادثة فأدرجه مختصرًا في explanation (ويمكنك كتابة تعليل موجز جدًا إذا كانت المعلومة واضحة)."
      : "10. اترك explanation فارغًا.",
    generateEnglish
      ? "11. ترجم نص كل سؤال إلى questionTextEn، وخياراته بنفس الترتيب إلى optionsEn، والعنوان المقترح إلى detectedTitleEn."
      : "11. لا تُترجم إلى الإنجليزية؛ اترك questionTextEn وoptionsEn وdetectedTitleEn فارغة.",
  ];

  let lastError: unknown = null;
  for (const modelName of modelChain) {
    const remaining = deadline - Date.now();
    if (remaining < 4_000) break;

    try {
      const result = await generateObject({
        model: googleProvider(modelName),
        schema: zodSchema(parsedExamSchema),
        abortSignal: AbortSignal.timeout(Math.min(32_000, remaining)),
        system: systemLines.join("\n"),
        prompt: `استخرج جميع أسئلة الاختبار من المحتوى التالي:\n\n${clipped}`,
      });

      const { questions, missingAnswerCount } = sanitizeQuestions(result.object.questions, sanitizeOpts);
      if (questions.length === 0) {
        return NextResponse.json(
          {
            error: "لم يُعثر على أسئلة واضحة في المحتوى. تأكد أن الرابط أو النص يحتوي على الأسئلة وخياراتها.",
            code: "EMPTY_CONTENT",
          },
          { status: 422 }
        );
      }

      const warnings = [...(result.object.warnings ?? [])].map((w) => w.trim()).filter(Boolean);
      if (missingAnswerCount > 0) {
        warnings.unshift(`يوجد ${missingAnswerCount} سؤال بدون إجابة صحيحة محددة — اخترها يدويًا من المعاينة أدناه.`);
      }

      const titleAr = suggestTitle ? (result.object.detectedTitleAr ?? "").trim() : "";
      const titleEn = suggestTitle && generateEnglish ? (result.object.detectedTitleEn ?? "").trim() : "";

      return NextResponse.json({
        source,
        parser: modelName,
        detectedTitleAr: titleAr,
        suggestedTitleAr: titleAr || null,
        suggestedTitleEn: titleEn || null,
        transcriptText: clipped,
        warnings,
        questions,
      });
    } catch (error) {
      lastError = error;
      console.error("[admin/exams/import-gemini]", { modelName, error });
    }
  }

  console.error("[admin/exams/import-gemini] all models failed", lastError);
  return NextResponse.json(
    { error: "تعذر تحليل النص بالذكاء الاصطناعي حاليًا. حاول مرة أخرى أو الصق الأسئلة بصيغة JSON." },
    { status: 502 }
  );
}