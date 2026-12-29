import { NextResponse } from "next/server";
import { generateObject, zodSchema, NoObjectGeneratedError } from "ai";
import { createGoogle } from "@ai-sdk/google";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { hasQuestionQualityIssue } from "@/lib/question-quality";
import {
  MAX_EXAM_SOURCE_CHARS,
  aiGenerationOutputSchema,
  aiRawQuestionSchema,
  aiReviewOutputSchema,
  generateExamInputSchema,
  isTrueFalsePair,
  pointsForDifficulty,
  shuffleArray,
  stripSubtitleFormatting,
  type DraftAiOption,
  type DraftAiQuestion,
  type ExamDiacritics,
  type ExamDifficulty,
  type ExamFormat,
  type ExamStyle,
} from "@/lib/ai-exam-generator";

export const runtime = "nodejs";
export const maxDuration = 60;

const DEADLINE_BUDGET_MS = 50_000;
const GEN_ATTEMPT_TIMEOUT_MS = 25_000;
const FALLBACK_ATTEMPT_TIMEOUT_MS = 16_000;
const REVIEW_TIMEOUT_MS = 8_000;

const geminiRawQuestionSchema = z.object({
  questionTextAr: z.string(),
  questionTextEn: z.string().optional(),
  kind: z.enum(["mcq", "true_false"]).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  options: z.array(z.string()),
  optionsEn: z.array(z.string()).optional(),
  correctIndex: z.number(),
  explanation: z.string().optional(),
});

const geminiGenerationSchema = z.object({
  suggestedTitleAr: z.string().optional(),
  suggestedTitleEn: z.string().optional(),
  questions: z.array(geminiRawQuestionSchema),
});

function coerceRawGeneration(input: unknown): z.infer<typeof aiGenerationOutputSchema> | null {
  if (!input || typeof input !== "object") return null;
  const obj = input as { suggestedTitleAr?: unknown; suggestedTitleEn?: unknown; questions?: unknown };
  if (!Array.isArray(obj.questions)) return null;
  const questions: z.infer<typeof aiRawQuestionSchema>[] = [];
  for (const raw of obj.questions) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const questionTextAr = typeof r.questionTextAr === "string" ? r.questionTextAr.trim().slice(0, 800) : "";
    if (questionTextAr.length < 3 || !Array.isArray(r.options)) continue;
    const rawOpts = r.options.map((item) => (typeof item === "string" ? item.trim().slice(0, 600) : ""));
    const rawIdx = typeof r.correctIndex === "number" && Number.isFinite(r.correctIndex) ? Math.round(r.correctIndex) : -1;
    if (rawIdx < 0 || rawIdx >= rawOpts.length || !rawOpts[rawIdx]) continue;
    const rawOptsEn = Array.isArray(r.optionsEn) ? r.optionsEn : null;
    const options: string[] = [];
    const optionsEn: string[] = [];
    let mappedIdx = -1;
    for (let i = 0; i < rawOpts.length; i += 1) {
      if (!rawOpts[i]) continue;
      if (i === rawIdx) mappedIdx = options.length;
      options.push(rawOpts[i]);
      if (rawOptsEn && rawOptsEn.length === rawOpts.length) {
        optionsEn.push(typeof rawOptsEn[i] === "string" ? rawOptsEn[i].trim().slice(0, 600) : "");
      }
      if (options.length >= 6) break;
    }
    if (options.length < 2 || mappedIdx === -1) continue;
    questions.push({
      questionTextAr,
      questionTextEn: typeof r.questionTextEn === "string" ? r.questionTextEn.trim().slice(0, 800) : undefined,
      kind: r.kind === "mcq" || r.kind === "true_false" ? r.kind : undefined,
      difficulty: r.difficulty === "easy" || r.difficulty === "medium" || r.difficulty === "hard" ? r.difficulty : undefined,
      options,
      optionsEn: rawOptsEn && optionsEn.length === options.length ? optionsEn : undefined,
      correctIndex: mappedIdx,
      explanation: typeof r.explanation === "string" ? r.explanation.trim().slice(0, 600) : undefined,
    });
    if (questions.length >= 30) break;
  }
  if (questions.length === 0) return null;
  return {
    suggestedTitleAr: typeof obj.suggestedTitleAr === "string" ? obj.suggestedTitleAr.trim().slice(0, 200) : undefined,
    suggestedTitleEn: typeof obj.suggestedTitleEn === "string" ? obj.suggestedTitleEn.trim().slice(0, 200) : undefined,
    questions,
  };
}
const SUBTITLE_FETCH_TIMEOUT_MS = 7_000;
const MAX_SUBTITLE_BYTES = 512 * 1024;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return true;
  }
  return false;
}

async function fetchSafeSubtitleText(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  let resolved: URL;
  if (trimmed.startsWith("/")) {
    const appUrl = (process.env.APP_URL ?? "").trim();
    if (!appUrl) {
      throw new Error("تعذر قراءة ملف الترجمة المحلي لأن APP_URL غير مضبوط.");
    }
    resolved = new URL(trimmed, appUrl);
  } else {
    resolved = new URL(trimmed);
    if (resolved.protocol !== "https:") {
      throw new Error("رابط ملف الترجمة غير مدعوم (يجب أن يكون https).");
    }
    if (isDisallowedHostname(resolved.hostname)) {
      throw new Error("رابط ملف الترجمة يشير إلى عنوان غير مسموح به.");
    }
  }

  const response = await fetch(resolved.toString(), {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(SUBTITLE_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error("تعذر تحميل ملف الترجمة المرفق بهذا الدرس.");
  }
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_SUBTITLE_BYTES) {
    throw new Error("ملف الترجمة المرفق كبير جدًا.");
  }
  const text = await response.text();
  if (text.length > MAX_SUBTITLE_BYTES) {
    return stripSubtitleFormatting(text.slice(0, MAX_SUBTITLE_BYTES));
  }
  return stripSubtitleFormatting(text);
}

function salvageGenerationOutput(error: unknown): z.infer<typeof aiGenerationOutputSchema> | null {
  if (!NoObjectGeneratedError.isInstance(error) || !error.text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(error.text);
  const raw = (fenced ? fenced[1] : error.text).trim();
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = aiGenerationOutputSchema.safeParse(parsed);
    if (validated.success) return validated.data;
    return coerceRawGeneration(parsed);
  } catch {
    return null;
  }
}

const DIFFICULTY_DESC: Record<ExamDifficulty, string> = {
  easy: "اجعل جميع الأسئلة سهلة ومباشرة تقيس التذكّر والفهم الأساسي (difficulty: easy).",
  medium: "اجعل جميع الأسئلة متوسطة تقيس الفهم الجيد وربط المعاني (difficulty: medium).",
  hard: "اجعل جميع الأسئلة صعبة ودقيقة تقيس الاستنباط والتمييز بين المسائل المتقاربة (difficulty: hard).",
  mixed: "وزّع الصعوبة بالتدرّج بين easy و medium و hard (تقريبًا 30% سهل، 40% متوسط، 30% صعب).",
};

const FORMAT_DESC: Record<ExamFormat, (optsCount: number) => string> = {
  mcq: (n) =>
    `جميع الأسئلة من نوع اختيار من متعدد (kind: "mcq")، وكل سؤال يتضمن ${n} خيارات بالضبط، خيار واحد فقط صحيح (correctIndex).`,
  true_false: () =>
    `جميع الأسئلة من نوع صواب أو خطأ (kind: "true_false")، وكل سؤال عبارة تقريرية واضحة مع خيارين بالضبط: ["صحيح", "خطأ"] ويكون correctIndex إما 0 للصحيح أو 1 للخطأ.`,
  mixed: (n) =>
    `امزج بين الاختيار من متعدد (kind: "mcq" بـ ${n} خيارات لكل سؤال، نحو 70% من الأسئلة) وصواب/خطأ (kind: "true_false" بخيارين ["صحيح", "خطأ"]، نحو 30% من الأسئلة).`,
};

const STYLE_LABELS: Record<ExamStyle, string> = {
  recall: "التذكّر والاستحضار المباشر للمعلومة أو التعريف أو الحكم",
  comprehension: "الفهم وتفسير المعاني والمقاصد وإعادة الصياغة",
  application: "التطبيق على مسألة أو مثال أو حالة عملية موجزة",
  analysis: "التحليل والتمييز بين المفاهيم المتقاربة والفروق الدقيقة أو الاستنباط",
};

const DIACRITICS_DESC: Record<ExamDiacritics, string> = {
  none: "اكتب الأسئلة والخيارات بدون تشكيل.",
  light: "استخدم ضبطًا خفيفًا بالشكل عند اللبس فقط (مثل المبني للمجهول أو الألفاظ المتشابهة).",
  full: "اضبط الكلمات المهمة والنصوص الشرعية والشواهد بالشكل الدقيق قدر الإمكان.",
};

function buildSystemPrompt(params: {
  questionCount: number;
  optionsCount: number;
  difficulty: ExamDifficulty;
  questionFormat: ExamFormat;
  questionStyles: ExamStyle[];
  diacriticsMode: ExamDiacritics;
  strictSourceOnly: boolean;
  includeExplanation: boolean;
  generateEnglish: boolean;
  suggestTitle: boolean;
  hasSourceText: boolean;
}): string {
  const styleList = params.questionStyles.map((s) => `- ${STYLE_LABELS[s]}`).join("\n");

  const lines = [
    "أنت مصمّم اختبارات تعليمية متخصّص لمنصة «سراج» العلمية، تبني أسئلة اختيار من متعدد وصواب/خطأ دقيقة وواضحة بالعربية الفصحى السليمة.",
    "",
    "القواعد الأساسية:",
    `- أعد ${params.questionCount} سؤالًا بالضبط (لا أكثر ولا أقل).`,
    `- ${FORMAT_DESC[params.questionFormat](params.optionsCount)}`,
    `- ${DIFFICULTY_DESC[params.difficulty]}`,
    `- ${DIACRITICS_DESC[params.diacriticsMode]}`,
    "- وزّع الأسئلة على الأنماط المهارية التالية:",
    styleList,
    "",
    "جودة الصياغة ومنع التسريب:",
    "- يجب أن يكون السؤال خاليًا من الغموض، وله إجابة واحدة صحيحة فقط لا تحتمل الجدل.",
    "- في أسئلة الاختيار من متعدد، اجعل المشتتات معقولة ومتقاربة في الطول والأسلوب، وتجنّب «جميع ما سبق» أو «لا شيء مما سبق» إلا إذا دعت الضرورة التربوية القصوى.",
    "- لا تسرّب الإجابة الصحيحة داخل نص السؤال ولا تقتبس عبارتها المميزة حرفيًا.",
    "- نوّع موقع الإجابة الصحيحة (correctIndex) عبر الأسئلة ولا تضعها دائمًا في الخيار الأول.",
    "- لا تكرّر الفكرة نفسها في أكثر من سؤال.",
  ];

  if (params.hasSourceText) {
    lines.push(
      params.strictSourceOnly
        ? "- الالتزام الصارم بالمصدر: استخرج كل الأسئلة والإجابات من النص المرفق فقط دون إضافة معلومات من خارجه."
        : "- اعتمد أساسًا على النص المرفق، ويمكنك الاستفادة من السياق العلمي المباشر للدرس عند الحاجة."
    );
  } else {
    lines.push(
      "- لم يُرفق نص تفريغ؛ استند بدقة إلى عنوان الدورة وعنوان الدرس والمحاور المذكورة، واقتصر على الحقائق العلمية المسلّم بها والثابتة فقط دون اختلاق نقول أو تفاصيل مظنونة."
    );
  }

  lines.push(
    params.includeExplanation
      ? "- أضف لكل سؤال حقل explanation مختصرًا في جملة واحدة يعلّل صحة الإجابة (للمراجعة الإدارية فقط)."
      : "- اترك حقل explanation فارغًا أو لا تُدرجه."
  );

  lines.push(
    params.generateEnglish
      ? "- وفّر ترجمة إنجليزية دقيقة لكل سؤال في questionTextEn ولكل خيار في optionsEn بنفس العدد والترتيب تمامًا مثل options."
      : "- لا تُضف حقلي questionTextEn و optionsEn."
  );

  if (params.suggestTitle) {
    lines.push(
      params.generateEnglish
        ? "- اقترح عنوانًا مختصرًا وواضحًا للاختبار في suggestedTitleAr وترجمته في suggestedTitleEn."
        : "- اقترح عنوانًا مختصرًا وواضحًا للاختبار في suggestedTitleAr."
    );
  }

  return lines.join("\n");
}

function normalizeQuestionList(
  rawQuestions: z.infer<typeof aiRawQuestionSchema>[],
  options: {
    questionCount: number;
    optionsCount: number;
    questionFormat: ExamFormat;
    difficulty: ExamDifficulty;
    pointsMode: "uniform" | "by_difficulty";
    defaultPoints: number;
    shuffleOptions: boolean;
    includeExplanation: boolean;
    generateEnglish: boolean;
  }
): DraftAiQuestion[] {
  const out: DraftAiQuestion[] = [];
  const seenStems = new Set<string>();

  for (const raw of rawQuestions) {
    const stem = raw.questionTextAr.replace(/\s+/g, " ").trim();
    if (stem.length < 3) continue;
    const stemKey = stem.replace(/[\u064B-\u065F\u0670]/g, "").toLowerCase();
    if (seenStems.has(stemKey)) continue;

    // Pair Arabic + aligned English options, deduplicating Arabic text while preserving correct answer.
    const paired: Array<{ ar: string; en: string; isCorrect: boolean }> = [];
    const seenOpts = new Set<string>();
    const hasAlignedEn =
      options.generateEnglish &&
      Array.isArray(raw.optionsEn) &&
      raw.optionsEn.length === raw.options.length;

    const correctIdx =
      raw.correctIndex >= 0 && raw.correctIndex < raw.options.length ? raw.correctIndex : -1;
    if (correctIdx === -1) continue;

    for (let i = 0; i < raw.options.length; i += 1) {
      const ar = (raw.options[i] ?? "").replace(/\s+/g, " ").trim();
      if (!ar) continue;
      const optKey = ar.replace(/[\u064B-\u065F\u0670]/g, "").toLowerCase();
      if (seenOpts.has(optKey)) continue;
      seenOpts.add(optKey);
      paired.push({
        ar,
        en: hasAlignedEn ? (raw.optionsEn?.[i] ?? "").trim() : "",
        isCorrect: i === correctIdx,
      });
    }

    if (paired.length < 2) continue;
    if (!paired.some((p) => p.isCorrect)) continue;

    const detectedTrueFalse =
      raw.kind === "true_false" ||
      isTrueFalsePair(paired.map((p) => ({ optionTextAr: p.ar }))) ||
      options.questionFormat === "true_false";

    const kind: "mcq" | "true_false" = detectedTrueFalse ? "true_false" : "mcq";

    // Optionally shuffle options (skip true/false pair so order stays consistent).
    const ordered =
      options.shuffleOptions && !isTrueFalsePair(paired.map((p) => ({ optionTextAr: p.ar })))
        ? shuffleArray(paired)
        : paired;

    const diff: "easy" | "medium" | "hard" =
      options.difficulty === "mixed"
        ? (raw.difficulty ?? "medium")
        : options.difficulty;

    const draftOptions: DraftAiOption[] = ordered.map((opt, idx) => ({
      id: `opt_${out.length}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      optionTextAr: opt.ar,
      optionTextEn: opt.en,
      isCorrect: opt.isCorrect,
    }));

    const correctOpt = draftOptions.find((o) => o.isCorrect);
    const qualityWarning =
      kind === "mcq" && correctOpt
        ? hasQuestionQualityIssue(stem, correctOpt.optionTextAr)
        : false;

    seenStems.add(stemKey);
    out.push({
      id: `q_${out.length}_${Math.random().toString(36).slice(2, 8)}`,
      questionTextAr: stem,
      questionTextEn: options.generateEnglish ? (raw.questionTextEn ?? "").trim() : "",
      kind,
      difficulty: diff,
      points: pointsForDifficulty(diff, options.pointsMode, options.defaultPoints),
      explanation: options.includeExplanation ? (raw.explanation ?? "").trim() : "",
      qualityWarning,
      options: draftOptions,
    });

    if (out.length >= options.questionCount) break;
  }

  return out;
}

export async function POST(request: Request) {
  try {
    const guard = await requireAdmin();
    if (guard.response) return guard.response;

    const body = await request.json().catch(() => null);
    const parsed = generateExamInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "بيانات الطلب غير صالحة." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const course = await prisma.course.findUnique({
      where: { id: input.courseId },
      select: { id: true, titleAr: true, titleEn: true, shortDescriptionAr: true },
    });
    if (!course) {
      return NextResponse.json({ error: "الدورة غير موجودة." }, { status: 404 });
    }

    let lesson: { id: string; titleAr: string; titleEn: string; subtitleUrl: string | null } | null = null;
    if (input.lessonId) {
      const foundLesson = await prisma.lesson.findUnique({
        where: { id: input.lessonId },
        select: { id: true, courseId: true, titleAr: true, titleEn: true, subtitleUrl: true },
      });
      if (!foundLesson || foundLesson.courseId !== input.courseId) {
        return NextResponse.json({ error: "الدرس المختار لا يتبع هذه الدورة." }, { status: 400 });
      }
      lesson = {
        id: foundLesson.id,
        titleAr: foundLesson.titleAr,
        titleEn: foundLesson.titleEn,
        subtitleUrl: foundLesson.subtitleUrl,
      };
    }

    let effectiveSource = "";
    if (input.sourceMode === "text") {
      effectiveSource = stripSubtitleFormatting(input.sourceText).slice(0, MAX_EXAM_SOURCE_CHARS);
    } else if (input.sourceMode === "subtitle") {
      if (!lesson?.subtitleUrl) {
        return NextResponse.json(
          { error: "هذا الدرس لا يحتوي على ملف ترجمة مرفق. اختر «من نص/تفريغ الدرس» أو «من عنوان الدرس»." },
          { status: 400 }
        );
      }
      try {
        effectiveSource = (await fetchSafeSubtitleText(lesson.subtitleUrl)).slice(0, MAX_EXAM_SOURCE_CHARS);
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "تعذر قراءة ملف الترجمة المرفق بالدرس." },
          { status: 400 }
        );
      }
      if (effectiveSource.length < 30) {
        return NextResponse.json(
          { error: "ملف الترجمة المرفق بالدرس فارغ أو قصير جدًا." },
          { status: 400 }
        );
      }
    }

    const avoidList: string[] = input.existingQuestions
      .map((q) => q.trim().slice(0, 200))
      .filter(Boolean);

    if (input.avoidExamId) {
      const dbQuestions = await prisma.examQuestion.findMany({
        where: { examId: input.avoidExamId },
        select: { questionTextAr: true },
        orderBy: { orderIndex: "asc" },
        take: 60,
      });
      for (const row of dbQuestions) {
        const stem = row.questionTextAr.trim().slice(0, 200);
        if (stem && !avoidList.includes(stem)) avoidList.push(stem);
      }
    }

    const apiKey = (
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      ""
    ).trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "خدمة التوليد الذكي غير مهيأة حاليًا (مفتاح Gemini مفقود)." },
        { status: 503 }
      );
    }

    const googleProvider = createGoogle({ apiKey });
    const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"];
    const override = (process.env.GENERATE_LESSON_EXAM_MODEL_CHAIN || process.env.GENERATE_MATN_QUIZZES_MODEL_CHAIN || "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    const modelChain = override.length > 0 ? override : DEFAULT_MODELS;

    const systemPrompt = buildSystemPrompt({
      questionCount: input.questionCount,
      optionsCount: input.optionsCount,
      difficulty: input.difficulty,
      questionFormat: input.questionFormat,
      questionStyles: input.questionStyles,
      diacriticsMode: input.diacriticsMode,
      strictSourceOnly: input.strictSourceOnly,
      includeExplanation: input.includeExplanation,
      generateEnglish: input.generateEnglish,
      suggestTitle: input.suggestTitle,
      hasSourceText: effectiveSource.length > 0,
    });

    const promptParts = [
      `الدورة: ${course.titleAr}`,
      lesson ? `الدرس: ${lesson.titleAr}` : "نوع الاختبار: اختبار شامل للدورة",
    ];
    if (!lesson && course.shortDescriptionAr) {
      promptParts.push(`وصف الدورة: ${course.shortDescriptionAr.slice(0, 600)}`);
    }
    if (input.focusInstructions.trim()) {
      promptParts.push(`محاور التركيز وتعليمات المشرف:\n${input.focusInstructions.trim()}`);
    }
    if (avoidList.length > 0) {
      promptParts.push(
        `الأسئلة الموجودة مسبقًا (لا تكرّرها ولا تُعد صياغتها بنفس الفكرة):\n${avoidList
          .slice(0, 40)
          .map((q, i) => `${i + 1}. ${q}`)
          .join("\n")}`
      );
    }
    if (effectiveSource) {
      promptParts.push(`المحتوى المرجعي:\n${effectiveSource}`);
    }
    promptParts.push(`ولّد الآن ${input.questionCount} سؤالًا بدقة وفق الإعدادات المحددة.`);

    const userPrompt = promptParts.join("\n\n");
    const deadline = Date.now() + DEADLINE_BUDGET_MS;

    let generated: z.infer<typeof aiGenerationOutputSchema> | null = null;
    let modelUsed = modelChain[0];
    const attemptErrors: string[] = [];

    for (const [index, modelName] of modelChain.entries()) {
      const remaining = deadline - Date.now();
      if (remaining <= 800) break;
      const attemptCap = Math.min(
        remaining,
        index === 0 ? GEN_ATTEMPT_TIMEOUT_MS : FALLBACK_ATTEMPT_TIMEOUT_MS
      );
      const useLowThinking =
        modelName === "gemini-3.5-flash-lite" || modelName === "gemini-3.1-flash-lite";
      try {
        const result = await generateObject({
          model: googleProvider(modelName),
          schema: zodSchema(geminiGenerationSchema),
          system: systemPrompt,
          prompt: userPrompt,
          ...(useLowThinking
            ? { providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" as const } } } }
            : {}),
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(attemptCap),
        });
        const coerced = coerceRawGeneration(result.object);
        if (!coerced) throw new Error("Empty or invalid questions payload");
        generated = coerced;
        modelUsed = modelName;
        break;
      } catch (error) {
        attemptErrors.push(`${modelName}: ${getErrorMessage(error).slice(0, 140)}`);
        const salvaged = salvageGenerationOutput(error);
        if (salvaged) {
          generated = salvaged;
          modelUsed = modelName;
          break;
        }
        console.error("[admin/exams/generate-ai]", { modelName, error });
      }
    }

    if (!generated) {
      return NextResponse.json(
        {
          error: "تعذر الاتصال بخدمة التوليد الذكي، حاول مجددًا.",
          details: (attemptErrors.join(" | ") || "No models attempted").slice(0, 450),
        },
        { status: 502 }
      );
    }

    let questions = normalizeQuestionList(generated.questions, {
      questionCount: input.questionCount,
      optionsCount: input.optionsCount,
      questionFormat: input.questionFormat,
      difficulty: input.difficulty,
      pointsMode: input.pointsMode,
      defaultPoints: input.defaultPoints,
      shuffleOptions: input.shuffleOptions,
      includeExplanation: input.includeExplanation,
      generateEnglish: input.generateEnglish,
    });

    if (questions.length === 0) {
      return NextResponse.json(
        { error: "لم ينجح النموذج في توليد أسئلة صالحة، حاول تعديل النص أو الإعدادات." },
        { status: 502 }
      );
    }

    // Optional targeted review pass for any MCQ stem flagged as leaking its answer
    let reviewedCount = 0;
    if (input.qualityReview) {
      const flagged = questions
        .map((q, index) => ({ q, index }))
        .filter((entry) => entry.q.qualityWarning);

      const remaining = Math.min(deadline - Date.now(), REVIEW_TIMEOUT_MS);
      if (flagged.length > 0 && remaining > 1_500) {
        try {
          const payload = flagged.map(({ q, index }) => ({
            index,
            questionTextAr: q.questionTextAr,
            correctAnswer: q.options.find((o) => o.isCorrect)?.optionTextAr ?? "",
          }));
          const revLowThinking =
            modelUsed === "gemini-3.5-flash-lite" || modelUsed === "gemini-3.1-flash-lite";
          const revResult = await generateObject({
            model: googleProvider(modelUsed),
            schema: zodSchema(aiReviewOutputSchema),
            system:
              "أنت مراجع تربوي للأسئلة. أعد صياغة الأسئلة التالية بحيث تختبر المعلومة دون تسريب الإجابة الصحيحة أو تكرار ألفاظها المميزة، وأعد revision لكل index فقط.",
            prompt: JSON.stringify(payload),
            ...(revLowThinking
              ? { providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" as const } } } }
              : {}),
            maxRetries: 0,
            abortSignal: AbortSignal.timeout(remaining),
          });
          const byIndex = new Map<number, string>();
          for (const rev of revResult.object.revisions) {
            const text = rev.questionTextAr.trim();
            if (text.length >= 3) byIndex.set(rev.index, text);
          }
          questions = questions.map((q, index) => {
            const rewritten = byIndex.get(index);
            if (!rewritten) return q;
            const correctText = q.options.find((o) => o.isCorrect)?.optionTextAr ?? "";
            const stillBad = hasQuestionQualityIssue(rewritten, correctText);
            if (stillBad) return q;
            reviewedCount += 1;
            return { ...q, questionTextAr: rewritten, qualityWarning: false };
          });
        } catch (reviewError) {
          console.error("[admin/exams/generate-ai] review pass failed", reviewError);
        }
      }
    }

    const fallbackTitleAr = lesson ? `اختبار ${lesson.titleAr}` : `اختبار ${course.titleAr}`;
    const suggestedTitleAr = input.suggestTitle
      ? (generated.suggestedTitleAr?.trim() || fallbackTitleAr)
      : null;
    const suggestedTitleEn =
      input.suggestTitle && input.generateEnglish
        ? (generated.suggestedTitleEn?.trim() || null)
        : null;

    return NextResponse.json({
      suggestedTitleAr,
      suggestedTitleEn,
      questions,
      modelUsed,
      sourceCharsUsed: effectiveSource.length,
      reviewedCount,
    });
  } catch (error) {
    console.error("[admin/exams/generate-ai]", error);
    return NextResponse.json({ error: "تعذر توليد الاختبار حاليًا." }, { status: 500 });
  }
}