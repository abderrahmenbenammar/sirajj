import { z } from "zod";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EXAM_SOURCE_MODE_VALUES = ["text", "subtitle", "topic"] as const;
export const EXAM_DIFFICULTY_VALUES = ["easy", "medium", "hard", "mixed"] as const;
export const EXAM_FORMAT_VALUES = ["mcq", "true_false", "mixed"] as const;
export const EXAM_STYLE_VALUES = ["recall", "comprehension", "application", "analysis"] as const;
export const EXAM_DIACRITICS_VALUES = ["none", "light", "full"] as const;
export const EXAM_POINTS_MODE_VALUES = ["uniform", "by_difficulty"] as const;

export type ExamSourceMode = (typeof EXAM_SOURCE_MODE_VALUES)[number];
export type ExamDifficulty = (typeof EXAM_DIFFICULTY_VALUES)[number];
export type ExamFormat = (typeof EXAM_FORMAT_VALUES)[number];
export type ExamStyle = (typeof EXAM_STYLE_VALUES)[number];
export type ExamDiacritics = (typeof EXAM_DIACRITICS_VALUES)[number];
export type ExamPointsMode = (typeof EXAM_POINTS_MODE_VALUES)[number];

export const MAX_EXAM_SOURCE_CHARS = 28_000;

export const generateExamInputSchema = z
  .object({
    courseId: z.string().trim().regex(UUID_RE, "معرّف الدورة غير صالح"),
    lessonId: z.string().trim().regex(UUID_RE, "معرّف الدرس غير صالح").nullable().optional(),
    avoidExamId: z.string().trim().regex(UUID_RE, "معرّف الاختبار غير صالح").nullable().optional(),
    sourceMode: z.enum(EXAM_SOURCE_MODE_VALUES).default("text"),
    sourceText: z.string().max(MAX_EXAM_SOURCE_CHARS + 2_000, "النص طويل جدًا").optional().default(""),
    questionCount: z.number().int().min(1, "سؤال واحد على الأقل").max(25, "الحد الأقصى 25 سؤالًا").default(5),
    optionsCount: z.number().int().min(2).max(5).default(4),
    difficulty: z.enum(EXAM_DIFFICULTY_VALUES).default("medium"),
    questionFormat: z.enum(EXAM_FORMAT_VALUES).default("mcq"),
    questionStyles: z
      .array(z.enum(EXAM_STYLE_VALUES))
      .min(1, "اختر نمطًا واحدًا على الأقل")
      .max(EXAM_STYLE_VALUES.length)
      .default(["recall", "comprehension"]),
    pointsMode: z.enum(EXAM_POINTS_MODE_VALUES).default("uniform"),
    defaultPoints: z.number().int().min(1).max(20).default(1),
    diacriticsMode: z.enum(EXAM_DIACRITICS_VALUES).default("light"),
    strictSourceOnly: z.boolean().default(true),
    qualityReview: z.boolean().default(true),
    includeExplanation: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    generateEnglish: z.boolean().default(false),
    suggestTitle: z.boolean().default(true),
    focusInstructions: z.string().max(1_000, "تعليمات التركيز طويلة جدًا").optional().default(""),
    existingQuestions: z.array(z.string().max(300)).max(60).optional().default([]),
  })
  .superRefine((data, ctx) => {
    if (data.sourceMode === "text" && stripSubtitleFormatting(data.sourceText).length < 30) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceText"],
        message: "أدخل نص الدرس أو تفريغه (30 حرفًا على الأقل)، أو اختر وضع «من عنوان الدرس».",
      });
    }
    if (data.sourceMode === "subtitle" && !data.lessonId) {
      ctx.addIssue({
        code: "custom",
        path: ["lessonId"],
        message: "اختر درسًا محددًا لاستخدام ملف الترجمة المرفق به.",
      });
    }
  });

export type GenerateExamInput = z.infer<typeof generateExamInputSchema>;

export const aiRawQuestionSchema = z.object({
  questionTextAr: z.string().min(3).max(800),
  questionTextEn: z.string().max(800).optional(),
  kind: z.enum(["mcq", "true_false"]).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  options: z.array(z.string().min(1).max(600)).min(2).max(6),
  optionsEn: z.array(z.string().max(600)).max(6).optional(),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().max(600).optional(),
});

export const aiGenerationOutputSchema = z.object({
  suggestedTitleAr: z.string().max(200).optional(),
  suggestedTitleEn: z.string().max(200).optional(),
  questions: z.array(aiRawQuestionSchema).min(1).max(30),
});

export const aiReviewOutputSchema = z.object({
  revisions: z
    .array(
      z.object({
        index: z.number().int().min(0).max(29),
        questionTextAr: z.string().min(3).max(800),
      })
    )
    .max(30),
});

export type DraftAiOption = {
  id: string;
  optionTextAr: string;
  optionTextEn: string;
  isCorrect: boolean;
};

export type DraftAiQuestion = {
  id: string;
  questionTextAr: string;
  questionTextEn: string;
  kind: "mcq" | "true_false";
  difficulty: "easy" | "medium" | "hard";
  points: number;
  explanation: string;
  qualityWarning: boolean;
  options: DraftAiOption[];
};

export type GenerateExamResponse = {
  suggestedTitleAr: string | null;
  suggestedTitleEn: string | null;
  questions: DraftAiQuestion[];
  modelUsed: string;
  sourceCharsUsed: number;
  reviewedCount: number;
};

export function stripSubtitleFormatting(raw: string): string {
  const cleaned = (raw ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^WEBVTT.*$/gim, "")
    .replace(/^NOTE[\s\S]*?(?=\n\n|$)/gm, "")
    .replace(/^STYLE[\s\S]*?(?=\n\n|$)/gm, "")
    .replace(/^REGION[\s\S]*?(?=\n\n|$)/gm, "")
    .replace(/^\s*\d+\s*$/gm, "")
    .replace(/^\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}.*$/gm, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return cleaned;
}

export function isTrueFalsePair(options: Array<{ optionTextAr: string }>): boolean {
  if (options.length !== 2) return false;
  const norm = (s: string) => s.replace(/[\u064B-\u065F\u0670]/g, "").trim();
  const a = norm(options[0].optionTextAr);
  const b = norm(options[1].optionTextAr);
  const truths = new Set(["صحيح", "صح", "صواب", "true"]);
  const falses = new Set(["خطا", "خطأ", "false"]);
  return (truths.has(a) && falses.has(b)) || (falses.has(a) && truths.has(b));
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function shuffleQuestionOptions<T extends { optionTextAr: string }>(
  options: T[],
  enabled: boolean
): T[] {
  if (!enabled || options.length < 2 || isTrueFalsePair(options)) return options;
  return shuffleArray(options);
}

export function pointsForDifficulty(
  difficulty: "easy" | "medium" | "hard",
  pointsMode: ExamPointsMode,
  defaultPoints: number
): number {
  const base = Number.isInteger(defaultPoints) && defaultPoints >= 1 ? defaultPoints : 1;
  if (pointsMode === "uniform") return base;
  if (difficulty === "easy") return base;
  if (difficulty === "medium") return base * 2;
  return base * 3;
}