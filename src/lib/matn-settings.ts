import { z } from "zod";
import { ALLOWED_DAILY_GOALS } from "@/lib/matn-srs";

export type LessonKind = "mcq" | "fill_blank" | "reorder" | "write" | "voice" | "trophy";
export type RegularLessonKind = Exclude<LessonKind, "trophy">;

export type LessonBlueprintConfig = {
  kind: LessonKind;
  shortLabel: string;
  title: string;
  description: string;
};

export type MatnPathSettingsDTO = {
  lessonsPerStage: number;
  questionsPerLesson: number;
  trophyQuestionsCount: number;
  reorderMaxWords: number;
  rotateQuestionsAcrossLessons: boolean;
  passThreshold: number;
  enforceSequence: boolean;
  strictLessonMode: boolean;
  adminBypassLock: boolean;
  surpriseEnabled: boolean;
  preTrophySurpriseCount: number;
  trophySurpriseCount: number;
  surpriseIncludeInTotal: boolean;
  lessonXp: number;
  trophyXp: number;
  dailyGoalOptions: number[];
  lessonBlueprints: LessonBlueprintConfig[];
  updatedAt: string | null;
};

export const MATN_PATH_SETTINGS_ID = "default";
export const ALLOWED_DAILY_GOAL_SET = new Set<number>(ALLOWED_DAILY_GOALS);

export const REGULAR_LESSON_KINDS: { value: RegularLessonKind; label: string; hint: string }[] = [
  { value: "mcq", label: "اختيار من متعدد", hint: "بدائل مموّهة وتصحيح فوري" },
  { value: "fill_blank", label: "ملء الفراغات", hint: "استحضار الكلمات المفتاحية" },
  { value: "reorder", label: "تركيب وترتيب", hint: "إعادة ترتيب كلمات المقطع" },
  { value: "write", label: "كتابة حرة", hint: "استدعاء نصّي حر بتقييم ذكي" },
  { value: "voice", label: "تسميع صوتي", hint: "تسميع شفهي عبر الميكروفون" },
];

export const DEFAULT_REGULAR_BLUEPRINTS: readonly LessonBlueprintConfig[] = [
  {
    kind: "mcq",
    shortLabel: "فهم وتمييز",
    title: "الدرس 1: فهم وتمييز",
    description: "اختيار من متعدد لترسيخ معاني المتن وألفاظه الأساسية",
  },
  {
    kind: "fill_blank",
    shortLabel: "تثبيت الألفاظ",
    title: "الدرس 2: تثبيت الألفاظ",
    description: "إكمال الكلمات المفتاحية داخل سياق النص",
  },
  {
    kind: "reorder",
    shortLabel: "تركيب وترتيب",
    title: "الدرس 3: تركيب وترتيب",
    description: "إعادة بناء العبارات بترتيبها الصحيح لتثبيت التسلسل",
  },
  {
    kind: "write",
    shortLabel: "استدعاء وتسميع",
    title: "الدرس 4: استدعاء وتسميع",
    description: "استذكار حر بالكتابة أو التسميع الصوتي مع مراجعة مباغتة",
  },
  {
    kind: "voice",
    shortLabel: "تلاوة وتسميع",
    title: "الدرس 5: تلاوة وتسميع",
    description: "تسميع صوتي متقن لترسيخ الحفظ الشفهي",
  },
];

export const DEFAULT_TROPHY_BLUEPRINT: LessonBlueprintConfig = {
  kind: "trophy",
  shortLabel: "الكأس الذهبي",
  title: "الدرس 5: الكأس الذهبي",
  description: "تحدٍّ شامل لجميع محاور المرحلة بأنماط متنوعة لفتح المرحلة التالية",
};

export const DEFAULT_MATN_PATH_SETTINGS: MatnPathSettingsDTO = {
  lessonsPerStage: 5,
  questionsPerLesson: 5,
  trophyQuestionsCount: 5,
  reorderMaxWords: 18,
  rotateQuestionsAcrossLessons: true,
  passThreshold: 85,
  enforceSequence: true,
  strictLessonMode: true,
  adminBypassLock: true,
  surpriseEnabled: true,
  preTrophySurpriseCount: 1,
  trophySurpriseCount: 2,
  surpriseIncludeInTotal: false,
  lessonXp: 15,
  trophyXp: 30,
  dailyGoalOptions: [...ALLOWED_DAILY_GOALS],
  lessonBlueprints: [
    ...DEFAULT_REGULAR_BLUEPRINTS.slice(0, 4),
    { ...DEFAULT_TROPHY_BLUEPRINT },
  ],
  updatedAt: null,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isLessonKind(value: unknown): value is LessonKind {
  return (
    value === "mcq" ||
    value === "fill_blank" ||
    value === "reorder" ||
    value === "write" ||
    value === "voice" ||
    value === "trophy"
  );
}

function cleanText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function resizeBlueprints(
  current: readonly Partial<LessonBlueprintConfig>[] | null | undefined,
  lessonsPerStage: number,
): LessonBlueprintConfig[] {
  const count = clampInt(lessonsPerStage, 5, 2, 8);
  const safeCurrent = Array.isArray(current) ? current : [];
  const regularInput = safeCurrent.filter((b) => b && b.kind !== "trophy");
  const trophyInput =
    safeCurrent.length > 0 && safeCurrent[safeCurrent.length - 1]?.kind === "trophy"
      ? safeCurrent[safeCurrent.length - 1]
      : safeCurrent.find((b) => b?.kind === "trophy");

  const result: LessonBlueprintConfig[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const existing = regularInput[i];
    const fallback = DEFAULT_REGULAR_BLUEPRINTS[i % DEFAULT_REGULAR_BLUEPRINTS.length];
    const kind: LessonKind =
      existing && isLessonKind(existing.kind) && existing.kind !== "trophy"
        ? existing.kind
        : fallback.kind;

    result.push({
      kind,
      shortLabel: cleanText(existing?.shortLabel, fallback.shortLabel, 40),
      title: cleanText(existing?.title, `الدرس ${i + 1}: ${fallback.shortLabel}`, 80),
      description: cleanText(existing?.description, fallback.description, 220),
    });
  }

  result.push({
    kind: "trophy",
    shortLabel: cleanText(trophyInput?.shortLabel, DEFAULT_TROPHY_BLUEPRINT.shortLabel, 40),
    title: cleanText(trophyInput?.title, `الدرس ${count}: الكأس الذهبي`, 80),
    description: cleanText(trophyInput?.description, DEFAULT_TROPHY_BLUEPRINT.description, 220),
  });

  return result;
}

export function normalizeDailyGoalOptions(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...ALLOWED_DAILY_GOALS];
  const valid = Array.from(
    new Set(
      raw
        .map((n) => (typeof n === "number" ? Math.round(n) : Number(n)))
        .filter((n) => Number.isFinite(n) && ALLOWED_DAILY_GOAL_SET.has(n)),
    ),
  ).sort((a, b) => a - b);

  return valid.length > 0 ? valid : [...ALLOWED_DAILY_GOALS];
}

export function normalizeMatnPathSettings(raw: unknown): MatnPathSettingsDTO {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lessonsPerStage = clampInt(src.lessonsPerStage, DEFAULT_MATN_PATH_SETTINGS.lessonsPerStage, 2, 8);
  const updatedAtRaw = src.updatedAt;
  const updatedAt =
    updatedAtRaw instanceof Date
      ? updatedAtRaw.toISOString()
      : typeof updatedAtRaw === "string"
        ? updatedAtRaw
        : null;

  return {
    lessonsPerStage,
    questionsPerLesson: clampInt(src.questionsPerLesson, DEFAULT_MATN_PATH_SETTINGS.questionsPerLesson, 1, 20),
    trophyQuestionsCount: clampInt(src.trophyQuestionsCount, DEFAULT_MATN_PATH_SETTINGS.trophyQuestionsCount, 1, 20),
    reorderMaxWords: clampInt(src.reorderMaxWords, DEFAULT_MATN_PATH_SETTINGS.reorderMaxWords, 4, 40),
    rotateQuestionsAcrossLessons:
      typeof src.rotateQuestionsAcrossLessons === "boolean"
        ? src.rotateQuestionsAcrossLessons
        : DEFAULT_MATN_PATH_SETTINGS.rotateQuestionsAcrossLessons,
    passThreshold: clampInt(src.passThreshold, DEFAULT_MATN_PATH_SETTINGS.passThreshold, 50, 100),
    enforceSequence:
      typeof src.enforceSequence === "boolean"
        ? src.enforceSequence
        : DEFAULT_MATN_PATH_SETTINGS.enforceSequence,
    strictLessonMode:
      typeof src.strictLessonMode === "boolean"
        ? src.strictLessonMode
        : DEFAULT_MATN_PATH_SETTINGS.strictLessonMode,
    adminBypassLock:
      typeof src.adminBypassLock === "boolean"
        ? src.adminBypassLock
        : DEFAULT_MATN_PATH_SETTINGS.adminBypassLock,
    surpriseEnabled:
      typeof src.surpriseEnabled === "boolean"
        ? src.surpriseEnabled
        : DEFAULT_MATN_PATH_SETTINGS.surpriseEnabled,
    preTrophySurpriseCount: clampInt(src.preTrophySurpriseCount, DEFAULT_MATN_PATH_SETTINGS.preTrophySurpriseCount, 0, 5),
    trophySurpriseCount: clampInt(src.trophySurpriseCount, DEFAULT_MATN_PATH_SETTINGS.trophySurpriseCount, 0, 5),
    surpriseIncludeInTotal:
      typeof src.surpriseIncludeInTotal === "boolean"
        ? src.surpriseIncludeInTotal
        : DEFAULT_MATN_PATH_SETTINGS.surpriseIncludeInTotal,
    lessonXp: clampInt(src.lessonXp, DEFAULT_MATN_PATH_SETTINGS.lessonXp, 0, 500),
    trophyXp: clampInt(src.trophyXp, DEFAULT_MATN_PATH_SETTINGS.trophyXp, 0, 1000),
    dailyGoalOptions: normalizeDailyGoalOptions(src.dailyGoalOptions),
    lessonBlueprints: resizeBlueprints(
      Array.isArray(src.lessonBlueprints) ? (src.lessonBlueprints as LessonBlueprintConfig[]) : [],
      lessonsPerStage,
    ),
    updatedAt,
  };
}

export const lessonBlueprintSchema = z.object({
  kind: z.enum(["mcq", "fill_blank", "reorder", "write", "voice", "trophy"]),
  shortLabel: z.string().trim().min(1, "الاسم المختصر مطلوب").max(40, "الاسم المختصر طويل جدًا"),
  title: z.string().trim().min(1, "عنوان الدرس مطلوب").max(80, "عنوان الدرس طويل جدًا"),
  description: z.string().trim().min(1, "وصف الدرس مطلوب").max(220, "وصف الدرس طويل جدًا"),
});

export const matnPathSettingsSchema = z.object({
  lessonsPerStage: z.number().int().min(2).max(8),
  questionsPerLesson: z.number().int().min(1).max(20),
  trophyQuestionsCount: z.number().int().min(1).max(20),
  reorderMaxWords: z.number().int().min(4).max(40),
  rotateQuestionsAcrossLessons: z.boolean(),
  passThreshold: z.number().int().min(50).max(100),
  enforceSequence: z.boolean(),
  strictLessonMode: z.boolean(),
  adminBypassLock: z.boolean(),
  surpriseEnabled: z.boolean(),
  preTrophySurpriseCount: z.number().int().min(0).max(5),
  trophySurpriseCount: z.number().int().min(0).max(5),
  surpriseIncludeInTotal: z.boolean(),
  lessonXp: z.number().int().min(0).max(500),
  trophyXp: z.number().int().min(0).max(1000),
  dailyGoalOptions: z
    .array(z.number().int())
    .min(1, "اختر هدفًا يوميًا واحدًا على الأقل")
    .refine(
      (arr) => arr.every((v) => ALLOWED_DAILY_GOAL_SET.has(v)),
      "قيم الأهداف اليومية غير مدعومة",
    ),
  lessonBlueprints: z.array(lessonBlueprintSchema).min(2).max(8),
});

export function formatQuestionsCountAr(count: number): string {
  if (count === 1) return "سؤال واحد";
  if (count === 2) return "سؤالان";
  if (count >= 3 && count <= 10) return `${count} أسئلة`;
  return `${count} سؤالًا`;
}

export function formatLessonsCountAr(count: number): string {
  if (count === 1) return "درس واحد";
  if (count === 2) return "درسان";
  if (count >= 3 && count <= 10) return `${count} دروس`;
  return `${count} درسًا`;
}

export const TROPHY_CYCLE_KINDS: readonly RegularLessonKind[] = [
  "mcq",
  "fill_blank",
  "reorder",
  "write",
];

const CANONICAL_QUIZ_ORDER: readonly RegularLessonKind[] = [
  "write",
  "reorder",
  "fill_blank",
  "mcq",
  "voice",
];

export function countAnswerWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function getActiveLessonQuizTypes(
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
): RegularLessonKind[] {
  const used = new Set<RegularLessonKind>();
  const activeBlueprints = settings.lessonBlueprints.slice(0, settings.lessonsPerStage);
  for (let i = 0; i < activeBlueprints.length; i += 1) {
    const bp = activeBlueprints[i];
    if (!bp) continue;
    if (i === settings.lessonsPerStage - 1 || bp.kind === "trophy") {
      for (const kind of TROPHY_CYCLE_KINDS) used.add(kind);
    } else {
      used.add(bp.kind);
    }
  }
  return CANONICAL_QUIZ_ORDER.filter((kind) => used.has(kind));
}

export function getStageQuestionTargets(
  settings: MatnPathSettingsDTO = DEFAULT_MATN_PATH_SETTINGS,
): {
  minRequired: number;
  recommendedPool: number;
  hasVoiceLesson: boolean;
  hasWriteLesson: boolean;
  hasReorderLesson: boolean;
} {
  const activeBlueprints = settings.lessonBlueprints.slice(0, settings.lessonsPerStage);
  const trophyIdx = settings.lessonsPerStage - 1;
  const minRequired = Math.max(settings.questionsPerLesson, settings.trophyQuestionsCount);
  const regularSlots = Math.max(0, trophyIdx);
  const recommendedPool = Math.min(20, minRequired + Math.max(0, regularSlots - 1));
  const hasVoiceLesson = activeBlueprints.some(
    (bp, idx) => idx < trophyIdx && bp.kind === "voice",
  );
  const hasWriteLesson = activeBlueprints.some(
    (bp, idx) => idx < trophyIdx && bp.kind === "write",
  );
  const hasReorderLesson = activeBlueprints.some(
    (bp, idx) => idx === trophyIdx || bp.kind === "trophy" || bp.kind === "reorder",
  );

  return {
    minRequired,
    recommendedPool,
    hasVoiceLesson,
    hasWriteLesson,
    hasReorderLesson,
  };
}