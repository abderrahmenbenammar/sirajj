"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Flame,
  ListOrdered,
  Lock,
  Mic,
  Pencil,
  Puzzle,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import type { StreakDTO } from "@/lib/matn-srs";
import {
  DEFAULT_MATN_PATH_SETTINGS,
  formatLessonsCountAr,
  formatQuestionsCountAr,
  type LessonKind,
  type MatnPathSettingsDTO,
} from "@/lib/matn-settings";
import type { MatnStageDTO, StageNodeDTO } from "@/lib/matn-stages";

type MutoonStagePathProps = {
  stages: MatnStageDTO[];
  initialStreak: StreakDTO;
  isAdmin?: boolean;
  settings?: MatnPathSettingsDTO;
};

const WINDING_OFFSETS = [
  "translate-x-0",
  "-translate-x-8 sm:-translate-x-14",
  "-translate-x-12 sm:-translate-x-20",
  "translate-x-8 sm:translate-x-14",
  "translate-x-0",
];

type SelectedNode = {
  matnId: string;
  stageNumber: number;
  matnTitle: string;
  node: StageNodeDTO;
};

function renderLessonIcon(kind: LessonKind, size = 28) {
  switch (kind) {
    case "mcq":
      return <BookOpen size={size} />;
    case "fill_blank":
      return <Puzzle size={size} />;
    case "reorder":
      return <ListOrdered size={size} />;
    case "write":
      return <Pencil size={size} />;
    case "voice":
      return <Mic size={size} />;
    case "trophy":
      return <Trophy size={size + 3} />;
  }
}

export default function MutoonStagePath({
  stages,
  initialStreak,
  isAdmin = false,
  settings = DEFAULT_MATN_PATH_SETTINGS,
}: MutoonStagePathProps) {
  const [streak, setStreak] = useState<StreakDTO>(initialStreak);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [updatingGoal, setUpdatingGoal] = useState(false);
  const [selected, setSelected] = useState<SelectedNode | null>(null);
  const [lockedHintKey, setLockedHintKey] = useState<string | null>(null);

  const goalPct = Math.min(
    100,
    Math.round((streak.todayXp / Math.max(1, streak.dailyGoalXp)) * 100),
  );

  const completedStages = stages.filter((s) => s.status === "completed").length;
  const bypassLock = isAdmin && settings.adminBypassLock;

  const updateDailyGoal = async (goalXp: number) => {
    if (updatingGoal || goalXp === streak.dailyGoalXp) return;
    setUpdatingGoal(true);
    try {
      const res = await fetch("/api/matn/review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyGoalXp: goalXp }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.streak) {
        setStreak(data.streak as StreakDTO);
        setShowGoalPicker(false);
      }
    } finally {
      setUpdatingGoal(false);
    }
  };

  let firstUncompletedStageHighlighted = false;

  return (
    <div className="mx-auto w-full max-w-2xl overflow-x-hidden px-4 py-6 sm:px-6">
      {/* Compact Duolingo-style top bar */}
      <div className="sticky top-2 z-20 mb-8 rounded-2xl border border-gray-200/80 bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold sm:text-sm ${
                streak.currentStreak > 0
                  ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-300"
                  : "border-gray-200 bg-gray-100 text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
              }`}
              title="سلسلة الأيام المتتالية"
            >
              <Flame size={15} className="shrink-0" />
              <span dir="ltr">{streak.currentStreak}</span>
            </span>

            <span
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300 sm:text-sm"
              title="مجموع نقاط الخبرة"
            >
              <Zap size={14} className="shrink-0" />
              <span dir="ltr">{streak.totalXp} XP</span>
            </span>

            <span
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
              title="درع تجميد السلسلة الأسبوعي"
            >
              <Shield size={13} className="shrink-0" />
              <span dir="ltr">{streak.streakFreezeCount}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowGoalPicker((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-700 transition-colors hover:border-emerald-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
          >
            <Target size={14} className="text-emerald-600 dark:text-emerald-400" />
            <span dir="ltr">
              {streak.todayXp}/{streak.dailyGoalXp} XP
            </span>
          </button>
        </div>

        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              streak.goalCompleted
                ? "bg-gradient-to-l from-emerald-500 to-teal-400"
                : "bg-gradient-to-l from-amber-500 to-emerald-500"
            }`}
            style={{ width: `${goalPct}%` }}
          />
        </div>

        <AnimatePresence>
          {showGoalPicker && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                  الهدف اليومي:
                </span>
                {settings.dailyGoalOptions.map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    disabled={updatingGoal}
                    onClick={() => void updateDailyGoal(goal)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold transition-colors disabled:opacity-60 ${
                      streak.dailyGoalXp === goal
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-gray-200 bg-white text-gray-600 hover:border-emerald-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                    }`}
                  >
                    <span dir="ltr">{goal} XP</span>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Header intro */}
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white">
          مسار المراحل والمتون
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-gray-500 dark:text-gray-400">
          كل مرحلة تضم {formatLessonsCountAr(settings.lessonsPerStage)} متنوعة تختتم بتحدّي الكأس الذهبي ·{" "}
          {settings.enforceSequence
            ? `أكمل كل درس بنسبة ${settings.passThreshold}% لفتح التالي`
            : "الانتقال بين الدروس مفتوح"}
        </p>
        {stages.length > 0 && (
          <p className="mt-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            أنجزت {completedStages} من {stages.length} مراحل
            {isAdmin
              ? bypassLock
                ? " · (وضع المشرف: جميع الدروس مفتوحة للمعاينة)"
                : " · (وضع المشرف: القفل التسلسلي مفعّل للتجربة)"
              : ""}
          </p>
        )}
      </div>

      {stages.length === 0 ? (
        <div className="rounded-3xl border border-gray-200/70 bg-white p-10 text-center dark:border-gray-800 dark:bg-gray-900">
          <BookOpen size={40} className="mx-auto text-gray-300 dark:text-gray-600" />
          <p className="mt-3 text-lg font-bold text-gray-900 dark:text-white">
            لا توجد مراحل مضافة بعد
          </p>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            سيضيف المشرف المتون والدروس قريبًا
          </p>
        </div>
      ) : (
        <div className="space-y-12 pb-8">
          {stages.map((stage) => {
            const isCompleted = stage.status === "completed";
            const isActive = stage.status === "active";
            const stagePct =
              stage.totalCount > 0
                ? Math.round((stage.passedCount / stage.totalCount) * 100)
                : 0;

            return (
              <section key={stage.matnId} className="space-y-7">
                {/* Unit Banner Card */}
                <div
                  className={`rounded-3xl border-b-4 px-5 py-4 shadow-md transition-colors ${
                    isCompleted
                      ? "border-amber-700 bg-gradient-to-l from-amber-500 via-emerald-600 to-teal-600 text-white"
                      : isActive
                        ? "border-emerald-800 bg-gradient-to-l from-emerald-500 to-emerald-600 text-white"
                        : "border-gray-300 bg-gray-100 text-gray-600 dark:border-gray-950 dark:bg-gray-800/90 dark:text-gray-400"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                            isCompleted || isActive
                              ? "bg-white/20 text-white"
                              : "bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                          }`}
                        >
                          المرحلة {stage.stageNumber}
                        </span>
                        {settings.surpriseEnabled && stage.surprisePoolCount > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              isCompleted || isActive
                                ? "bg-amber-300/25 text-amber-100"
                                : "bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400"
                            }`}
                          >
                            <Zap size={11} />
                            أسئلة مباغتة من السابق
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1.5 text-lg font-extrabold leading-snug sm:text-xl">
                        {stage.title}
                      </h2>
                      {stage.description && (
                        <p
                          className={`mt-1 line-clamp-2 text-xs leading-5 sm:text-sm ${
                            isCompleted || isActive
                              ? "text-white/85"
                              : "text-gray-500 dark:text-gray-400"
                          }`}
                        >
                          {stage.description}
                        </p>
                      )}
                    </div>

                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        isCompleted
                          ? "bg-amber-300/30 text-amber-100"
                          : isActive
                            ? "bg-white/20 text-white"
                            : "bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400"
                      }`}
                    >
                      {isCompleted ? (
                        <Trophy size={22} />
                      ) : isActive ? (
                        <BookOpen size={22} />
                      ) : (
                        <Lock size={20} />
                      )}
                    </span>
                  </div>

                  {stage.totalCount > 0 && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                        <span>
                          {isCompleted
                            ? `مكتملة ومتقنة (${stage.totalCount}/${stage.totalCount} دروس)`
                            : isActive
                              ? `التقدّم: ${stage.passedCount}/${stage.totalCount} دروس`
                              : "أكمل المرحلة السابقة لفتحها"}
                        </span>
                        <span dir="ltr">{stagePct}%</span>
                      </div>
                      <div
                        className={`h-2 w-full overflow-hidden rounded-full ${
                          isCompleted || isActive
                            ? "bg-black/20"
                            : "bg-gray-200 dark:bg-gray-700"
                        }`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isCompleted || isActive ? "bg-amber-300" : "bg-gray-400"
                          }`}
                          style={{ width: `${stagePct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Winding Lesson Nodes */}
                {stage.nodes.length === 0 ? (
                  <p className="text-center text-xs font-medium text-gray-400 dark:text-gray-500">
                    لا توجد أسئلة مضافة لهذه المرحلة بعد
                  </p>
                ) : (
                  <div className="flex flex-col items-center gap-7 py-2">
                    {stage.nodes.map((node, localIdx) => {
                      const isTrophy = node.isTrophy;
                      const offsetClass = isTrophy
                        ? "translate-x-0"
                        : WINDING_OFFSETS[localIdx % WINDING_OFFSETS.length];

                      const nodeKey = `${stage.matnId}:${node.index}`;
                      const isSelected =
                        selected?.matnId === stage.matnId &&
                        selected.node.index === node.index;
                      const isLocked = node.status === "locked";
                      const isNodeDone = node.status === "completed";
                      const isNodeActive = node.status === "active";

                      let showStartPill = false;
                      if (
                        !firstUncompletedStageHighlighted &&
                        isNodeActive &&
                        stage.nodes.findIndex((n) => n.status === "active") === localIdx
                      ) {
                        showStartPill = true;
                        firstUncompletedStageHighlighted = true;
                      }

                      const nodeBg = isTrophy
                        ? isNodeDone
                          ? "bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 border-amber-700 text-amber-950 shadow-xl shadow-amber-500/35 ring-4 ring-amber-300/40"
                          : isNodeActive
                            ? "bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 border-amber-700 text-amber-950 shadow-xl shadow-amber-500/35 ring-4 ring-amber-400/40"
                            : "bg-gray-200 border-amber-500/40 text-amber-700/50 dark:bg-gray-800 dark:border-amber-500/30 dark:text-amber-400/45"
                        : isNodeDone
                          ? "bg-emerald-500 border-emerald-700 text-white shadow-lg shadow-emerald-500/25"
                          : isNodeActive
                            ? "bg-emerald-500 border-emerald-700 text-white shadow-lg shadow-emerald-500/35 ring-4 ring-emerald-400/35 dark:ring-emerald-500/30"
                            : "bg-gray-200 border-gray-300 text-gray-400 dark:bg-gray-800 dark:border-gray-950 dark:text-gray-500";

                      const prevNode = localIdx > 0 ? stage.nodes[localIdx - 1] : null;
                      const lockReason = prevNode
                        ? `أكمل «${prevNode.label}» أولًا بنسبة ${settings.passThreshold}% لفتح هذا الدرس`
                        : "أكمل المرحلة السابقة (بما فيها الكأس الذهبي) لفتح هذا الدرس";

                      const bonusXp = isTrophy ? settings.trophyXp : settings.lessonXp;
                      const totalShown = settings.surpriseIncludeInTotal
                        ? node.totalCount + node.surpriseCount
                        : node.totalCount;

                      return (
                        <div key={nodeKey} className="relative flex w-full flex-col items-center">
                          <div className={`relative flex flex-col items-center ${offsetClass}`}>
                            {showStartPill && (
                              <motion.span
                                animate={{ y: [0, -5, 0] }}
                                transition={{
                                  duration: 1.6,
                                  repeat: Infinity,
                                  ease: "easeInOut",
                                }}
                                className={`mb-2 rounded-xl border bg-white px-3 py-1 text-xs font-extrabold shadow-md dark:bg-gray-900 ${
                                  isTrophy
                                    ? "border-amber-300 text-amber-700 dark:border-amber-600 dark:text-amber-300"
                                    : "border-emerald-200 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300"
                                }`}
                              >
                                {isTrophy ? "التحدّي الذهبي" : "ابدأ"}
                              </motion.span>
                            )}

                            <motion.button
                              type="button"
                              whileTap={isLocked ? { x: [0, -6, 6, -4, 4, 0] } : { scale: 0.94 }}
                              onClick={() => {
                                if (isLocked) {
                                  setLockedHintKey(nodeKey);
                                  setSelected(null);
                                  return;
                                }
                                setLockedHintKey(null);
                                setSelected((prev) =>
                                  prev?.matnId === stage.matnId &&
                                  prev.node.index === node.index
                                    ? null
                                    : {
                                        matnId: stage.matnId,
                                        stageNumber: stage.stageNumber,
                                        matnTitle: stage.title,
                                        node,
                                      },
                                );
                              }}
                              aria-label={node.title}
                              className={`relative flex ${
                                isTrophy ? "h-24 w-24" : "h-20 w-20"
                              } items-center justify-center rounded-full border-b-[6px] transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/50 active:translate-y-1 active:border-b-2 ${nodeBg}`}
                            >
                              {isTrophy ? (
                                <Trophy
                                  size={36}
                                  className={isLocked ? "opacity-75" : "fill-amber-950/15"}
                                />
                              ) : isNodeDone ? (
                                <Check size={34} strokeWidth={3} />
                              ) : isLocked ? (
                                <Lock size={28} />
                              ) : (
                                renderLessonIcon(node.kind, 29)
                              )}

                              {isTrophy && isNodeDone && (
                                <span
                                  title="مكتمل"
                                  className="absolute -bottom-1 -start-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white shadow dark:border-gray-900"
                                >
                                  <Check size={14} strokeWidth={3} />
                                </span>
                              )}

                              {isTrophy && isLocked && (
                                <span
                                  title="مقفل"
                                  className="absolute -bottom-1 -start-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-gray-500 text-white shadow dark:border-gray-900"
                                >
                                  <Lock size={12} />
                                </span>
                              )}

                              {!isTrophy && (
                                <span
                                  className={`absolute -bottom-1 -start-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-extrabold shadow dark:border-gray-900 ${
                                    isLocked
                                      ? "bg-gray-300 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                                      : "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                                  }`}
                                >
                                  {node.lessonNumber}
                                </span>
                              )}

                              {node.surpriseCount > 0 && !isLocked && (
                                <span
                                  title={`يشمل ${node.surpriseCount} سؤال مباغت من مرحلة سابقة`}
                                  className="absolute -top-1 -end-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-white shadow dark:border-gray-900"
                                >
                                  <Zap size={13} className="fill-white" />
                                </span>
                              )}
                            </motion.button>

                            <span
                              className={`mt-2 text-center text-xs font-bold ${
                                isTrophy
                                  ? isLocked
                                    ? "text-amber-600/60 dark:text-amber-400/50"
                                    : "text-amber-600 dark:text-amber-400"
                                  : isLocked
                                    ? "text-gray-400 dark:text-gray-500"
                                    : "text-gray-700 dark:text-gray-200"
                              }`}
                            >
                              {isTrophy ? node.label : `الدرس ${node.lessonNumber}: ${node.label}`}
                            </span>

                            {lockedHintKey === nodeKey && isLocked && (
                              <motion.p
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="mt-1.5 max-w-[240px] rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-center text-[11px] font-semibold text-gray-600 shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                              >
                                {lockReason}
                              </motion.p>
                            )}
                          </div>

                          {/* Inline Popover Launch Card */}
                          <AnimatePresence>
                            {isSelected && selected && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.94, y: -6 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.94, y: -6 }}
                                transition={{ type: "spring", stiffness: 320, damping: 26 }}
                                className={`mt-4 w-full max-w-xs rounded-2xl border-2 p-4 text-center shadow-xl ${
                                  selected.node.isTrophy
                                    ? "border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/60"
                                    : selected.node.status === "completed"
                                      ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/40"
                                      : "border-emerald-400 bg-white dark:border-emerald-700 dark:bg-gray-900"
                                }`}
                              >
                                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
                                  المرحلة {selected.stageNumber} · {selected.matnTitle}
                                </p>
                                <h3 className="mt-0.5 text-base font-extrabold text-gray-900 dark:text-white">
                                  {selected.node.title}
                                </h3>
                                <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300">
                                  {selected.node.description}
                                </p>
                                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold">
                                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                                    {formatQuestionsCountAr(totalShown)}
                                  </span>
                                  {selected.node.surpriseCount > 0 && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                                      <Zap size={11} />
                                      {settings.surpriseIncludeInTotal
                                        ? `منها ${selected.node.surpriseCount} مباغت`
                                        : `+${selected.node.surpriseCount} مباغت من السابق`}
                                    </span>
                                  )}
                                  {selected.node.status !== "completed" && bonusXp > 0 && (
                                    <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200" dir="ltr">
                                      +{bonusXp} XP
                                    </span>
                                  )}
                                  {selected.node.status === "completed" && selected.node.bestScore > 0 && (
                                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                      أفضل نتيجة: {selected.node.bestScore}%
                                    </span>
                                  )}
                                </div>
                                <Link
                                  href={`/dashboard/mutoon/${selected.matnId}?lesson=${selected.node.index}`}
                                  className={`mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-xl border-b-4 px-4 py-2.5 text-sm font-extrabold text-white transition-all active:translate-y-0.5 active:border-b-2 ${
                                    selected.node.isTrophy
                                      ? "border-amber-700 bg-amber-500 hover:bg-amber-600"
                                      : "border-emerald-800 bg-emerald-600 hover:bg-emerald-700"
                                  }`}
                                >
                                  {selected.node.isTrophy ? (
                                    <Trophy size={15} />
                                  ) : (
                                    <Sparkles size={15} />
                                  )}
                                  {selected.node.status === "completed"
                                    ? "إعادة الدرس للمراجعة"
                                    : selected.node.isTrophy
                                      ? "ابدأ تحدّي الكأس الذهبي"
                                      : "ابدأ الدرس"}
                                  <ArrowLeft size={15} />
                                </Link>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          {/* End of path badge */}
          <div className="flex flex-col items-center pt-2 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed border-gray-300 bg-gray-50 text-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-500">
              <Sparkles size={22} />
            </span>
            <p className="mt-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
              نهاية المراحل الحالية — ستُضاف متون ودروس جديدة قريبًا
            </p>
          </div>
        </div>
      )}
    </div>
  );
}