import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  MATN_PATH_SETTINGS_ID,
  type MatnPathSettingsDTO,
  normalizeMatnPathSettings,
} from "@/lib/matn-settings";

export async function getMatnPathSettings(): Promise<MatnPathSettingsDTO> {
  try {
    const row = await prisma.matnPathSettings.findUnique({
      where: { id: MATN_PATH_SETTINGS_ID },
    });
    if (!row) {
      return DEFAULT_MATN_PATH_SETTINGS;
    }
    return normalizeMatnPathSettings(row);
  } catch (error) {
    console.error("LOAD_MATN_PATH_SETTINGS_ERROR:", error);
    return DEFAULT_MATN_PATH_SETTINGS;
  }
}

export async function saveMatnPathSettings(
  input: Omit<MatnPathSettingsDTO, "updatedAt">,
): Promise<MatnPathSettingsDTO> {
  const normalized = normalizeMatnPathSettings(input);

  const saved = await prisma.matnPathSettings.upsert({
    where: { id: MATN_PATH_SETTINGS_ID },
    create: {
      id: MATN_PATH_SETTINGS_ID,
      lessonsPerStage: normalized.lessonsPerStage,
      questionsPerLesson: normalized.questionsPerLesson,
      trophyQuestionsCount: normalized.trophyQuestionsCount,
      reorderMaxWords: normalized.reorderMaxWords,
      rotateQuestionsAcrossLessons: normalized.rotateQuestionsAcrossLessons,
      passThreshold: normalized.passThreshold,
      enforceSequence: normalized.enforceSequence,
      strictLessonMode: normalized.strictLessonMode,
      adminBypassLock: normalized.adminBypassLock,
      surpriseEnabled: normalized.surpriseEnabled,
      preTrophySurpriseCount: normalized.preTrophySurpriseCount,
      trophySurpriseCount: normalized.trophySurpriseCount,
      surpriseIncludeInTotal: normalized.surpriseIncludeInTotal,
      lessonXp: normalized.lessonXp,
      trophyXp: normalized.trophyXp,
      dailyGoalOptions: normalized.dailyGoalOptions as unknown as Prisma.InputJsonValue,
      lessonBlueprints: normalized.lessonBlueprints as unknown as Prisma.InputJsonValue,
    },
    update: {
      lessonsPerStage: normalized.lessonsPerStage,
      questionsPerLesson: normalized.questionsPerLesson,
      trophyQuestionsCount: normalized.trophyQuestionsCount,
      reorderMaxWords: normalized.reorderMaxWords,
      rotateQuestionsAcrossLessons: normalized.rotateQuestionsAcrossLessons,
      passThreshold: normalized.passThreshold,
      enforceSequence: normalized.enforceSequence,
      strictLessonMode: normalized.strictLessonMode,
      adminBypassLock: normalized.adminBypassLock,
      surpriseEnabled: normalized.surpriseEnabled,
      preTrophySurpriseCount: normalized.preTrophySurpriseCount,
      trophySurpriseCount: normalized.trophySurpriseCount,
      surpriseIncludeInTotal: normalized.surpriseIncludeInTotal,
      lessonXp: normalized.lessonXp,
      trophyXp: normalized.trophyXp,
      dailyGoalOptions: normalized.dailyGoalOptions as unknown as Prisma.InputJsonValue,
      lessonBlueprints: normalized.lessonBlueprints as unknown as Prisma.InputJsonValue,
    },
  });

  return normalizeMatnPathSettings(saved);
}