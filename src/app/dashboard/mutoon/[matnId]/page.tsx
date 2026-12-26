import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Lock, Trophy } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  type QuizProgressDTO,
  buildStreakDTO,
  serializeQuizProgress,
} from "@/lib/matn-srs";
import { getMatnPathSettings } from "@/lib/matn-settings.server";
import {
  type LessonProgressDTO,
  buildLessonSessionItems,
  buildMatnStages,
  makeLessonKey,
} from "@/lib/matn-stages";
import MatnQuizTaker, { type MatnQuizItem } from "@/components/matn/MatnQuizTaker";

export const dynamic = "force-dynamic";

export default async function MatnStageTestPage({
  params,
  searchParams,
}: {
  params: Promise<{ matnId: string }>;
  searchParams: Promise<{ lesson?: string; node?: string }>;
}) {
  const { matnId } = await params;
  const resolvedSearch = await searchParams;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/auth/login");

  const isAdmin = session?.user?.role === "ADMIN";
  const now = new Date();

  const [allMutoon, progressRows, lessonRows, streakRow, settings] = await Promise.all([
    prisma.matn.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        description: true,
        quizzes: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            matnId: true,
            question: true,
            correctAnswer: true,
            lessonIndex: true,
            type: true,
            options: true,
            createdAt: true,
          },
        },
      },
    }),
    prisma.matnQuizProgress.findMany({ where: { userId } }),
    prisma.matnLessonProgress.findMany({ where: { userId } }),
    prisma.userStudyStreak.findUnique({ where: { userId } }),
    getMatnPathSettings(),
  ]);

  const stageIdx = allMutoon.findIndex((m) => m.id === matnId);
  if (stageIdx === -1) notFound();

  const progressByQuizId: Record<string, QuizProgressDTO> = {};
  for (const row of progressRows) {
    progressByQuizId[row.quizId] = serializeQuizProgress(row, now);
  }

  const lessonProgressByKey: Record<string, LessonProgressDTO> = {};
  for (const row of lessonRows) {
    lessonProgressByKey[makeLessonKey(row.matnId, row.lessonIndex)] = {
      matnId: row.matnId,
      lessonIndex: row.lessonIndex,
      bestScore: row.bestScore,
      lastScore: row.lastScore,
      attempts: row.attempts,
      isCompleted: row.isCompleted,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }

  const bypassLock = isAdmin && settings.adminBypassLock;
  const stages = buildMatnStages(allMutoon, lessonProgressByKey, bypassLock, settings);
  const currentStage = stages[stageIdx];
  const currentMatn = allMutoon[stageIdx];

  if (currentMatn.quizzes.length === 0 || currentStage.nodes.length === 0) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 text-center">
        <Link
          href="/dashboard/mutoon"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500 hover:text-emerald-600 dark:text-gray-400"
        >
          <ArrowRight size={16} />
          العودة إلى خريطة المراحل
        </Link>
        <div className="mt-6 rounded-3xl border border-gray-200 bg-white p-8 dark:border-gray-800 dark:bg-gray-900">
          <h1 className="text-lg font-bold text-gray-900 dark:text-white">{currentMatn.title}</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            لا توجد أسئلة مضافة لهذه المرحلة بعد.
          </p>
        </div>
      </div>
    );
  }

  const rawParam = resolvedSearch.lesson ?? resolvedSearch.node ?? "";
  const requestedLesson = Number.parseInt(rawParam, 10);
  const firstActiveIdx = currentStage.nodes.findIndex((n) => n.status === "active");
  const lessonIndex =
    Number.isInteger(requestedLesson) &&
    requestedLesson >= 0 &&
    requestedLesson < settings.lessonsPerStage
      ? requestedLesson
      : firstActiveIdx >= 0
        ? firstActiveIdx
        : 0;

  const currentNode = currentStage.nodes[lessonIndex];

  if (currentNode.status === "locked" && !bypassLock) {
    const prevNode = lessonIndex > 0 ? currentStage.nodes[lessonIndex - 1] : null;
    const activeLessonInStage = firstActiveIdx >= 0 ? currentStage.nodes[firstActiveIdx] : null;
    const jumpTarget = activeLessonInStage
      ? {
          href: `/dashboard/mutoon/${currentMatn.id}?lesson=${activeLessonInStage.index}`,
          label: `الانتقال إلى ${activeLessonInStage.title}`,
        }
      : {
          href: "/dashboard/mutoon",
          label: "العودة إلى خريطة المراحل",
        };

    return (
      <div className="mx-auto w-full max-w-lg px-4 py-12 text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gray-200 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
          <Lock size={28} />
        </span>
        <h1 className="mt-4 text-xl font-extrabold text-gray-900 dark:text-white">
          هذا الدرس مقفل حاليًا
        </h1>
        <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-400">
          {prevNode
            ? `أكمل «${prevNode.title}» أولًا بنسبة ${settings.passThreshold}% فأكثر لفتح «${currentNode.title}».`
            : `أكمل المرحلة السابقة (بما فيها درس الكأس الذهبي) لفتح المرحلة ${currentStage.stageNumber}.`}
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href={jumpTarget.href}
            className="inline-flex items-center justify-center gap-2 rounded-xl border-b-4 border-emerald-800 bg-emerald-600 px-6 py-3 text-sm font-extrabold text-white transition-all hover:bg-emerald-700"
          >
            {jumpTarget.label}
          </Link>
          {activeLessonInStage && (
            <Link
              href="/dashboard/mutoon"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-5 py-3 text-sm font-bold text-gray-700 hover:border-emerald-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              <ArrowRight size={16} />
              خريطة المراحل
            </Link>
          )}
        </div>
      </div>
    );
  }

  const sessionQuizzes: MatnQuizItem[] = buildLessonSessionItems(
    allMutoon,
    stageIdx,
    lessonIndex,
    progressByQuizId,
    settings,
    now,
  );

  let nextDestination: { href: string; label: string } | null = null;
  if (lessonIndex + 1 < settings.lessonsPerStage) {
    const nextNode = currentStage.nodes[lessonIndex + 1];
    nextDestination = {
      href: `/dashboard/mutoon/${currentMatn.id}?lesson=${lessonIndex + 1}`,
      label: nextNode.isTrophy
        ? `الانتقال إلى ${nextNode.label} 🏆`
        : `الانتقال إلى ${nextNode.title}`,
    };
  } else {
    const nextStage = stages.slice(stageIdx + 1).find((s) => s.quizCount > 0);
    if (nextStage) {
      nextDestination = {
        href: `/dashboard/mutoon/${nextStage.matnId}?lesson=0`,
        label: `الانتقال إلى المرحلة ${nextStage.stageNumber}: ${nextStage.title}`,
      };
    }
  }

  const initialStreak = buildStreakDTO(streakRow, now);
  const isTrophyLesson = lessonIndex === settings.lessonsPerStage - 1;
  const stageLabel = `المرحلة ${currentStage.stageNumber} · ${currentNode.title}`;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link
          href="/dashboard/mutoon"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-600 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
        >
          <ArrowRight size={14} />
          خريطة المراحل
        </Link>
        <p className="inline-flex items-center gap-1.5 truncate text-sm font-bold text-gray-800 dark:text-gray-200">
          {isTrophyLesson && <Trophy size={15} className="shrink-0 text-amber-500" />}
          <span className="truncate">{currentMatn.title}</span>
        </p>
      </div>

      <MatnQuizTaker
        title={currentNode.title}
        stageLabel={stageLabel}
        quizzes={sessionQuizzes}
        initialProgress={progressByQuizId}
        initialStreak={initialStreak}
        nextDestination={nextDestination}
        backHref="/dashboard/mutoon"
        isAdminPreview={bypassLock}
        lessonMatnId={currentMatn.id}
        lessonIndex={lessonIndex}
        strictLessonMode={true}
        isTrophyLesson={isTrophyLesson}
        passThreshold={settings.passThreshold}
        adaptiveInLessons={!settings.strictLessonMode}
        requireSessionPass={settings.strictLessonMode}
      />
    </div>
  );
}