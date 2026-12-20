import { NextResponse } from "next/server";
import { generateObject, zodSchema } from "ai";
import { createGoogle } from "@ai-sdk/google";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { fetchGeminiShareTranscript, GeminiShareError } from "@/lib/gemini-share";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_QUESTIONS = 50;
const MAX_RAW_CHARS = 80_000;
const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

const requestSchema = z.object({
  url: z.string().trim().max(1000).optional(),
  rawText: z.string().trim().max(MAX_RAW_CHARS).optional(),
});

const parsedExamSchema = z.object({
  detectedTitleAr: z.string().optional(),
  warnings: z.array(z.string()).optional(),
  questions: z.array(
    z.object({
      questionTextAr: z.string(),
      points: z.number().optional(),
      options: z.array(z.string()),
      correctIndex: z.number(),
    })
  ),
});

export interface ImportedQuestionItem {
  questionTextAr: string;
  points: number;
  options: Array<{ optionTextAr: string; isCorrect: boolean }>;
  needsCorrectAnswer: boolean;
}

function sanitizeQuestions(rawQuestions: Array<{
  questionTextAr: string;
  points?: number;
  options: string[];
  correctIndex: number;
}>): { questions: ImportedQuestionItem[]; missingAnswerCount: number } {
  const questions: ImportedQuestionItem[] = [];
  let missingAnswerCount = 0;

  for (const raw of rawQuestions) {
    const questionTextAr = raw.questionTextAr.trim().slice(0, 1000);
    if (questionTextAr.length < 2) continue;

    const options: string[] = [];
    let mappedCorrect = -1;
    const rawCorrect = Number.isFinite(raw.correctIndex) ? Math.round(raw.correctIndex) : -1;

    raw.options.forEach((opt, idx) => {
      const cleaned = opt.trim().slice(0, 600);
      if (!cleaned) return;
      if (idx === rawCorrect) mappedCorrect = options.length;
      options.push(cleaned);
    });

    if (options.length < 2) continue;

    const needsCorrectAnswer = mappedCorrect < 0 || mappedCorrect >= options.length;
    if (needsCorrectAnswer) missingAnswerCount += 1;

    const rawPts = typeof raw.points === "number" && Number.isFinite(raw.points) ? Math.round(raw.points) : 1;
    const points = rawPts >= 1 && rawPts <= 100 ? rawPts : 1;

    questions.push({
      questionTextAr,
      points,
      options: options.slice(0, 8).map((text, idx) => ({
        optionTextAr: text,
        isCorrect: !needsCorrectAnswer && idx === mappedCorrect,
      })),
      needsCorrectAnswer: needsCorrectAnswer || mappedCorrect >= 8,
    });

    if (questions.length >= MAX_QUESTIONS) break;
  }

  return { questions, missingAnswerCount };
}

function tryFastParseJson(rawText: string): { detectedTitleAr?: string; questions: ImportedQuestionItem[]; missingAnswerCount: number } | null {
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

  let title: string | undefined;
  let arr: unknown;
  if (Array.isArray(data)) {
    arr = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (typeof obj.titleAr === "string") title = obj.titleAr.trim();
    else if (typeof obj.title === "string") title = obj.title.trim();
    else if (typeof obj.detectedTitleAr === "string") title = obj.detectedTitleAr.trim();
    arr = obj.questions;
  }

  if (!Array.isArray(arr) || arr.length === 0) return null;

  const normalized: Array<{ questionTextAr: string; points?: number; options: string[]; correctIndex: number }> = [];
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

    const opts: string[] = [];
    let correctIdx = typeof row.correctIndex === "number" ? row.correctIndex : -1;
    row.options.forEach((opt, idx) => {
      if (typeof opt === "string") {
        opts.push(opt);
      } else if (opt && typeof opt === "object") {
        const o = opt as Record<string, unknown>;
        const t = typeof o.optionTextAr === "string" ? o.optionTextAr : typeof o.textAr === "string" ? o.textAr : typeof o.text === "string" ? o.text : "";
        if (o.isCorrect === true && correctIdx === -1) correctIdx = idx;
        opts.push(t);
      }
    });

    normalized.push({
      questionTextAr: qText,
      points: typeof row.points === "number" ? row.points : 1,
      options: opts,
      correctIndex: correctIdx,
    });
  }

  const { questions, missingAnswerCount } = sanitizeQuestions(normalized);
  if (questions.length === 0) return null;
  return { detectedTitleAr: title, questions, missingAnswerCount };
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

  const { url, rawText } = parsedBody.data;
  if (!url && !rawText) {
    return NextResponse.json({ error: "أدخل رابط محادثة Gemini أو الصق نص الاختبار." }, { status: 400 });
  }

  let source: "link" | "paste" = rawText ? "paste" : "link";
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

  // Fast path: pasted clean JSON requires zero AI call
  const fastResult = tryFastParseJson(sourceText);
  if (fastResult) {
    const warnings: string[] = [];
    if (fastResult.missingAnswerCount > 0) {
      warnings.push(`يوجد ${fastResult.missingAnswerCount} سؤال بدون إجابة صحيحة محددة — اخترها يدويًا قبل الحفظ.`);
    }
    return NextResponse.json({
      source,
      parser: "json",
      detectedTitleAr: fastResult.detectedTitleAr ?? "",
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

  let lastError: unknown = null;
  for (const modelName of modelChain) {
    try {
      const result = await generateObject({
        model: googleProvider(modelName),
        schema: zodSchema(parsedExamSchema),
        abortSignal: AbortSignal.timeout(35_000),
        system: [
          "أنت مستخرج دقيق لأسئلة الاختبارات من محادثات Gemini باللغة العربية.",
          "مهمتك استخراج الأسئلة الفعلية وخياراتها وإجابتها الصحيحة من نص الاختبار كما وردت تمامًا دون اختراع أسئلة جديدة.",
          "القواعد الصارمة:",
          "1. تجاهل رسائل التعليمات الخاصة بالمستخدم ومقدمات وخواتيم المساعد.",
          "2. إذا وُجدت أكثر من نسخة للاختبار في المحادثة فاعتمد أحدث نسخة مكتملة فقط.",
          "3. أزل ترقيم الأسئلة من بداية نص السؤال (مثل '1-' أو 'السؤال 1:') وأزل حروف الخيارات من بداية كل خيار (مثل 'أ)' أو 'ب.' أو 'A)').",
          "4. لأسئلة الصح والخطأ ضع الخيارين ['صح', 'خطأ'] وحدد correctIndex بدقة (0 لصح و1 لخطأ).",
          "5. ابحث عن الإجابة الصحيحة سواء كانت بجانب السؤال (مثل ✅ أو نص عريض أو 'الإجابة الصحيحة:') أو في مفتاح الإجابات أسفل المحادثة.",
          "6. لا تخمّن الإجابة الصحيحة أبدًا إذا لم تُذكر في النص: في هذه الحالة ضع correctIndex: -1 وأضف ملاحظة مختصرة في warnings.",
          "7. ضع الدرجة المكتوبة لكل سؤال إن وُجدت، وإلا 1.",
          "8. إذا وُجد عنوان واضح للاختبار اكتبه في detectedTitleAr.",
        ].join("\n"),
        prompt: `استخرج جميع أسئلة الاختبار من المحتوى التالي:\n\n${clipped}`,
      });

      const { questions, missingAnswerCount } = sanitizeQuestions(result.object.questions);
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

      return NextResponse.json({
        source,
        parser: modelName,
        detectedTitleAr: (result.object.detectedTitleAr ?? "").trim(),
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