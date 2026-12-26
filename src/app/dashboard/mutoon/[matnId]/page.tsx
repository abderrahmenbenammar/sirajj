import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  type QuizProgressDTO,
  buildStreakDTO,
  serializeQuizProgress,
} from "@/lib/matn-srs";
import {
  type SurpriseCandidate,
  buildMatnStages,
  chunkMatnQuizzes,
  computeSurpriseCount,
  interleaveSurpriseQuestions,
  pickSurpriseQuizzes,
} from "@/lib/matn-stages";
import MatnQuizTaker, { type MatnQuizItem } from "@/components/matn/MatnQuizTaker";

export const dynamic = "force-dynamic";

export default async function MatnStageTestPage({
  params,
  searchParams,
}: {
  params: Promise<{ matnId: string }>;
  searchParams: Promise<{ node?: string }>;
}) {
  const { matnId } = await params;
  const resolvedSearch = await searchParams;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/auth/login");

  const isAdmin = session?.user?.role === "ADMIN";
  const now = new Date();

  const [allMutoon, progressRows, streakRow] = await Promise.all([
    prisma.matn.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        description: true,
        quizzes: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            matnId: true,
            question: true,
            correctAnswer: true,
            type: true,
            options: true,
            createdAt: true,
          },
        },
      },
    }),
    prisma.matnQuizProgress.findMany({ where: { userId } }),
    prisma.userStudyStreak.findUnique({ where: { userId } }),
  ]);

  const stageIdx = allMutoon.findIndex((m) => m.id === matnId);
  if (stageIdx === -1) notFound();

  const progressByQuizId: Record<string, QuizProgressDTO> = {};
  for (const row of progressRows) {
    progressByQuizId[row.quizId] = serializeQuizProgress(row, now);
  }

  const stages = buildMatnStages(allMutoon, progressByQuizId, isAdmin);
  const currentStage = stages[stageIdx];
  const currentMatn = allMutoon[stageIdx];
  const chunks = chunkMatnQuizzes(currentMatn.quizzes);

  if (chunks.length === 0) {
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

  const requestedNode = Number.parseInt(resolvedSearch.node ?? "", 10);
  const firstActiveNodeIdx = currentStage.nodes.findIndex((n) => n.status === "active");
  const nodeIndex =
    Number.isInteger(requestedNode) && requestedNode >= 0 && requestedNode < chunks.length
      ? requestedNode
      : firstActiveNodeIdx >= 0
        ? firstActiveNodeIdx
        : 0;

  const currentNode = currentStage.nodes[nodeIndex];

  if (currentNode.status === "locked" && !isAdmin) {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-12 text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gray-200 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
          <Lock size={28} />
        </span>
        <h1 className="mt-4 text-xl font-extrabold text-gray-900 dark:text-white">
          المرحلة مقفلة حاليًا
        </h1>
        <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-400">
          أكمل الاختبار السابق بنجاح (85% فأكثر) لفتح «{currentNode.label}» في المرحلة{" "}
          {currentStage.stageNumber}.
        </p>
        <Link
          href="/dashboard/mutoon"
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl border-b-4 border-emerald-800 bg-emerald-600 px-6 py-3 text-sm font-extrabold text-white transition-all hover:bg-emerald-700"
        >
          <ArrowRight size={16} />
          العودة إلى خريطة المراحل
        </Link>
      </div>
    );
  }

  // Pull surprise anti-forgetting questions from earlier stages (0 .. stageIdx - 1).
  const earlierPool: SurpriseCandidate[] = allMutoon
    .slice(0, stageIdx)
    .flatMap((prevMatn) =>
      prevMatn.quizzes.map((q) => ({
        ...q,
        matnTitle: prevMatn.title,
      })),
    );

  const currentChunkItems: MatnQuizItem[] = chunks[nodeIndex].map((q) => ({
    id: q.id,
    matnId: q.matnId,
    matnTitle: currentMatn.title,
    isSurprise: false,
    question: q.question,
    correctAnswer: q.correctAnswer,
    type: q.type,
    options: q.options,
  }));

  const surpriseCount = computeSurpriseCount(currentChunkItems.length, earlierPool.length);
  const pickedSurprises: MatnQuizItem[] = pickSurpriseQuizzes(
    earlierPool,
    progressByQuizId,
    surpriseCount,
    now,
  ).map((q) => ({
    id: q.id,
    matnId: q.matnId,
    matnTitle: q.matnTitle,
    isSurprise: true,
    question: q.question,
    correctAnswer: q.correctAnswer,
    type: q.type,
    options: q.options,
  }));

  const sessionQuizzes = interleaveSurpriseQuestions(currentChunkItems, pickedSurprises);

  // Determine next test or next stage jump destination.
  let nextDestination: { href: string; label: string } | null = null;
  if (nodeIndex + 1 < chunks.length) {
    const nextNode = currentStage.nodes[nodeIndex + 1];
    nextDestination = {
      href: `/dashboard/mutoon/${currentMatn.id}?node=${nodeIndex + 1}`,
      label: `الانتقال إلى ${nextNode.label}`,
    };
  } else {
    const nextStage = stages.slice(stageIdx + 1).find((s) => s.totalCount > 0);
    if (nextStage) {
      nextDestination = {
        href: `/dashboard/mutoon/${nextStage.matnId}?node=0`,
        label: `الانتقال إلى المرحلة ${nextStage.stageNumber}: ${nextStage.title}`,
      };
    }
  }

  const initialStreak = buildStreakDTO(streakRow, now);
  const stageLabel =
    chunks.length > 1
      ? `المرحلة ${currentStage.stageNumber} · ${currentNode.label}`
      : `المرحلة ${currentStage.stageNumber}`;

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
        <p className="truncate text-sm font-bold text-gray-800 dark:text-gray-200">
          {currentMatn.title}
        </p>
      </div>

      <MatnQuizTaker
        title={currentNode.label}
        stageLabel={stageLabel}
        quizzes={sessionQuizzes}
        initialProgress={progressByQuizId}
        initialStreak={initialStreak}
        nextDestination={nextDestination}
        backHref="/dashboard/mutoon"
        isAdminPreview={isAdmin}
      />
    </div>
  );
}