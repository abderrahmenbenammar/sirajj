"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Eye,
  Layers,
  ListOrdered,
  Loader2,
  Lock,
  Mic,
  Pencil,
  Puzzle,
  RotateCcw,
  Save,
  ShieldCheck,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import { ALLOWED_DAILY_GOALS } from "@/lib/matn-srs";
import {
  REGULAR_LESSON_KINDS,
  formatLessonsCountAr,
  formatQuestionsCountAr,
  resizeBlueprints,
  type LessonBlueprintConfig,
  type LessonKind,
  type MatnPathSettingsDTO,
  type RegularLessonKind,
} from "@/lib/matn-settings";
import SirajDialog, { useSirajConfirm, useSirajMessage } from "@/components/ui/SirajDialog";

function ToggleRow({
  id,
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-gray-200/80 bg-gray-50/60 p-3.5 transition-colors hover:border-emerald-300 dark:border-gray-800 dark:bg-gray-800/40 dark:hover:border-emerald-700"
    >
      <div className="min-w-0">
        <p className="text-sm font-bold text-gray-900 dark:text-white">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-gray-500 dark:text-gray-400">
          {description}
        </p>
      </div>
      <div className="relative mt-0.5 shrink-0">
        <input
          id={id}
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="block h-6 w-11 rounded-full bg-gray-300 transition-colors peer-checked:bg-emerald-600 peer-disabled:opacity-50 dark:bg-gray-700" />
        <span className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:-translate-x-5 ltr:peer-checked:translate-x-5" />
      </div>
    </label>
  );
}

function renderKindIcon(kind: LessonKind, size = 16) {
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
      return <Trophy size={size} />;
  }
}

function comparableSnapshot(s: MatnPathSettingsDTO): string {
  const { updatedAt: _u, ...rest } = s;
  return JSON.stringify(rest);
}

export default function MatnPathSettingsPanel({
  initialSettings,
  totalStages,
}: {
  initialSettings: MatnPathSettingsDTO;
  totalStages: number;
}) {
  const router = useRouter();
  const { dialog, notify } = useSirajMessage();
  const { dialog: confirmDialog, confirm } = useSirajConfirm();

  const [saved, setSaved] = useState<MatnPathSettingsDTO>(initialSettings);
  const [draft, setDraft] = useState<MatnPathSettingsDTO>(initialSettings);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const isDirty = useMemo(
    () => comparableSnapshot(draft) !== comparableSnapshot(saved),
    [draft, saved],
  );

  const busy = saving || resetting;

  const setLessonsCount = (nextCount: number) => {
    const safeCount = Math.min(8, Math.max(2, Math.round(nextCount)));
    setDraft((prev) => ({
      ...prev,
      lessonsPerStage: safeCount,
      lessonBlueprints: resizeBlueprints(prev.lessonBlueprints, safeCount),
    }));
  };

  const updateBlueprint = (idx: number, patch: Partial<LessonBlueprintConfig>) => {
    setDraft((prev) => {
      const next = prev.lessonBlueprints.map((item, i) => {
        if (i !== idx) return item;
        const isTrophySlot = i === prev.lessonsPerStage - 1;
        return {
          ...item,
          ...patch,
          kind: isTrophySlot ? "trophy" : (patch.kind ?? item.kind),
        };
      });
      return { ...prev, lessonBlueprints: next };
    });
  };

  const moveBlueprint = (idx: number, dir: -1 | 1) => {
    setDraft((prev) => {
      const maxRegularIdx = prev.lessonsPerStage - 2;
      const target = idx + dir;
      if (idx < 0 || idx > maxRegularIdx || target < 0 || target > maxRegularIdx) {
        return prev;
      }
      const next = [...prev.lessonBlueprints];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, lessonBlueprints: next };
    });
  };

  const toggleGoalOption = (goal: number) => {
    setDraft((prev) => {
      const exists = prev.dailyGoalOptions.includes(goal);
      if (exists && prev.dailyGoalOptions.length <= 1) {
        notify("يجب إبقاء هدف يومي واحد على الأقل مفعّلًا.", "error");
        return prev;
      }
      const next = exists
        ? prev.dailyGoalOptions.filter((g) => g !== goal)
        : [...prev.dailyGoalOptions, goal].sort((a, b) => a - b);
      return { ...prev, dailyGoalOptions: next };
    });
  };

  const handleSave = async () => {
    if (busy || !isDirty) return;
    setSaving(true);
    try {
      const { updatedAt: _u, ...payload } = draft;
      const res = await fetch("/api/admin/mutoon-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.settings) {
        notify(
          typeof data?.error === "string" ? data.error : "تعذر حفظ إعدادات المسار",
          "error",
        );
        return;
      }
      setSaved(data.settings as MatnPathSettingsDTO);
      setDraft(data.settings as MatnPathSettingsDTO);
      notify("تم حفظ الإعدادات وتطبيقها فورًا على مسار المتون.", "success");
      router.refresh();
    } catch {
      notify("تعذر الاتصال بالخادم أثناء الحفظ.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    const ok = await confirm(
      "سيتم إعادة جميع إعدادات المسار وقوالب الدروس إلى القيم الافتراضية (5 دروس × 5 أسئلة، نجاح 85%، قفل تسلسلي مفعّل). هل تريد المتابعة؟",
      {
        type: "warning",
        title: "استعادة الإعدادات الافتراضية",
        confirmLabel: "نعم، استعادة الافتراضي",
        confirmVariant: "danger",
      },
    );
    if (!ok) return;

    setResetting(true);
    try {
      const res = await fetch("/api/admin/mutoon-settings", { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.settings) {
        notify(
          typeof data?.error === "string"
            ? data.error
            : "تعذر استعادة الإعدادات الافتراضية",
          "error",
        );
        return;
      }
      setSaved(data.settings as MatnPathSettingsDTO);
      setDraft(data.settings as MatnPathSettingsDTO);
      notify("تمت استعادة الإعدادات الافتراضية بنجاح.", "success");
      router.refresh();
    } catch {
      notify("تعذر الاتصال بالخادم.", "error");
    } finally {
      setResetting(false);
    }
  };

  const lastUpdatedLabel = useMemo(() => {
    if (!saved.updatedAt) return "الإعدادات الافتراضية للنظام";
    try {
      return `آخر حفظ: ${new Intl.DateTimeFormat("ar-DZ", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(saved.updatedAt))}`;
    } catch {
      return null;
    }
  }, [saved.updatedAt]);

  const trophyIdx = draft.lessonsPerStage - 1;

  return (
    <div className="space-y-6 pb-20">
      {/* Live Preview Header Card */}
      <section className="rounded-2xl border border-emerald-200/80 bg-gradient-to-l from-emerald-50/80 via-white to-amber-50/50 p-5 dark:border-emerald-900/60 dark:from-emerald-950/30 dark:via-gray-900 dark:to-amber-950/20">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
              <Eye size={14} />
              معاينة حيّة لبنية كل مرحلة ({totalStages} مراحل حالية)
            </p>
            <h2 className="mt-1 text-base font-extrabold text-gray-900 dark:text-white">
              {formatLessonsCountAr(draft.lessonsPerStage)} · نجاح {draft.passThreshold}% ·{" "}
              {draft.enforceSequence ? "قفل تسلسلي مفعّل" : "وصول حر بدون قفل"}
            </h2>
            {lastUpdatedLabel && (
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {lastUpdatedLabel}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
          >
            {resetting ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
            استعادة الافتراضي
          </button>
        </div>

        {/* Visual stage nodes preview */}
        <div className="mt-4 flex flex-wrap items-stretch gap-2.5">
          {draft.lessonBlueprints.slice(0, draft.lessonsPerStage).map((bp, idx) => {
            const isTrophy = idx === trophyIdx;
            const rawTarget = isTrophy ? draft.trophyQuestionsCount : draft.questionsPerLesson;
            const rawSurprise = !draft.surpriseEnabled
              ? 0
              : isTrophy
                ? draft.trophySurpriseCount
                : idx === trophyIdx - 1
                  ? draft.preTrophySurpriseCount
                  : 0;
            const displayedSurprise = draft.surpriseIncludeInTotal
              ? Math.min(rawSurprise, Math.max(0, rawTarget - 1))
              : rawSurprise;
            const baseCount = draft.surpriseIncludeInTotal
              ? Math.max(1, rawTarget - displayedSurprise)
              : rawTarget;
            const xp = isTrophy ? draft.trophyXp : draft.lessonXp;

            return (
              <div
                key={`preview-${idx}`}
                className={`flex min-w-[140px] flex-1 flex-col justify-between rounded-xl border p-3 text-xs ${
                  isTrophy
                    ? "border-amber-300 bg-amber-50/90 dark:border-amber-700 dark:bg-amber-950/40"
                    : "border-gray-200 bg-white/90 dark:border-gray-700 dark:bg-gray-900/90"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      isTrophy
                        ? "bg-amber-400 text-amber-950"
                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                    }`}
                  >
                    {renderKindIcon(isTrophy ? "trophy" : bp.kind, 14)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-extrabold text-gray-900 dark:text-white">
                      {idx + 1}. {bp.shortLabel}
                    </p>
                    <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                      {draft.surpriseIncludeInTotal && displayedSurprise > 0
                        ? `${baseCount + displayedSurprise} (${displayedSurprise} مباغت)`
                        : `${baseCount}${displayedSurprise > 0 ? ` + ${displayedSurprise} مباغت` : ""} أسئلة`}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] font-bold text-amber-700 dark:text-amber-300" dir="ltr">
                  +{xp} XP
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 1: Structure & Questions */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <Layers size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
              هيكل الدروس والأسئلة
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              التحكم في عدد دروس المرحلة وعدد أسئلة كل درس وطول مقاطع الترتيب
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="set-lessons" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              عدد الدروس في المرحلة (2–8)
            </label>
            <input
              id="set-lessons"
              type="number"
              min={2}
              max={8}
              disabled={busy}
              value={draft.lessonsPerStage}
              onChange={(e) => setLessonsCount(Number(e.target.value) || 2)}
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="set-q-per-lesson" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              عدد أسئلة الدرس العادي (1–20)
            </label>
            <input
              id="set-q-per-lesson"
              type="number"
              min={1}
              max={20}
              disabled={busy}
              value={draft.questionsPerLesson}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  questionsPerLesson: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                }))
              }
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="set-trophy-q" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              عدد أسئلة الكأس الذهبي (1–20)
            </label>
            <input
              id="set-trophy-q"
              type="number"
              min={1}
              max={20}
              disabled={busy}
              value={draft.trophyQuestionsCount}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  trophyQuestionsCount: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                }))
              }
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="set-reorder-max" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              حد كلمات «تركيب وترتيب» (4–40)
            </label>
            <input
              id="set-reorder-max"
              type="number"
              min={4}
              max={40}
              disabled={busy}
              value={draft.reorderMaxWords}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  reorderMaxWords: Math.min(40, Math.max(4, Number(e.target.value) || 4)),
                }))
              }
              className="admin-input"
            />
          </div>
        </div>

        <div className="mt-4">
          <ToggleRow
            id="set-rotate"
            title="تدوير ترتيب الأسئلة عند التساوي"
            description="إذا كان المتن يضم تمامًا نفس عدد أسئلة الدرس (مثل 5 أسئلة)، يبدأ كل درس من سؤال مختلف لزيادة التنوّع."
            checked={draft.rotateQuestionsAcrossLessons}
            disabled={busy}
            onChange={(checked) =>
              setDraft((p) => ({ ...p, rotateQuestionsAcrossLessons: checked }))
            }
          />
        </div>
      </section>

      {/* Section 2: Passing, Locks & Modes */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <Lock size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
              معايير الاجتياز والأقفال والأنماط
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              تحديد شروط فتح الدروس والمراحل وصلاحية تجاوز القفل للمشرف
            </p>
          </div>
        </div>

        <div className="mb-4 max-w-md rounded-xl border border-gray-200/80 bg-gray-50/60 p-3.5 dark:border-gray-800 dark:bg-gray-800/40">
          <div className="flex items-center justify-between">
            <label htmlFor="set-pass-threshold" className="text-sm font-bold text-gray-900 dark:text-white">
              نسبة النجاح المطلوبة للدرس
            </label>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" dir="ltr">
              {draft.passThreshold}%
            </span>
          </div>
          <input
            id="set-pass-threshold"
            type="range"
            min={50}
            max={100}
            step={1}
            disabled={busy}
            value={draft.passThreshold}
            onChange={(e) =>
              setDraft((p) => ({ ...p, passThreshold: Number(e.target.value) }))
            }
            className="mt-2 w-full accent-emerald-600"
          />
          <div className="flex justify-between text-[11px] text-gray-400" dir="ltr">
            <span>50%</span>
            <span>75%</span>
            <span>85%</span>
            <span>100%</span>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <ToggleRow
            id="set-enforce-seq"
            title="القفل التسلسلي الصارم"
            description="يُلزم الطالب بإتمام الدرس السابق لفتح التالي وإتمام الكأس الذهبي لفتح المرحلة التالية."
            checked={draft.enforceSequence}
            disabled={busy}
            onChange={(checked) => setDraft((p) => ({ ...p, enforceSequence: checked }))}
          />

          <ToggleRow
            id="set-strict-mode"
            title="تثبيت نمط كل درس"
            description="يبقي كل درس على نمطه المحدّد ويشترط اجتياز أسئلة الجلسة الحالية (عند التعطيل يتكيّف النمط تلقائيًا مع الإتقان)."
            checked={draft.strictLessonMode}
            disabled={busy}
            onChange={(checked) => setDraft((p) => ({ ...p, strictLessonMode: checked }))}
          />

          <ToggleRow
            id="set-admin-bypass"
            title="فتح جميع الدروس للمشرف"
            description="يسمح لحساب المشرف بمعاينة أي درس مباشرةً. عطّله لتجربة الأقفال الحقيقية كطالب."
            checked={draft.adminBypassLock}
            disabled={busy}
            onChange={(checked) => setDraft((p) => ({ ...p, adminBypassLock: checked }))}
          />
        </div>
      </section>

      {/* Section 3: Surprise Questions */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Zap size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
              الأسئلة المباغتة من المراحل السابقة
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              دمج أسئلة مراجعة عشوائية ذكية بدءًا من المرحلة الثانية لترسيخ المحفوظ
            </p>
          </div>
        </div>

        <ToggleRow
          id="set-surprise-enabled"
          title="تفعيل الأسئلة المباغتة"
          description="تختار الأولوية للأسئلة المستحقّة للمراجعة أو التي أخطأ فيها الطالب سابقًا."
          checked={draft.surpriseEnabled}
          disabled={busy}
          onChange={(checked) => setDraft((p) => ({ ...p, surpriseEnabled: checked }))}
        />

        {draft.surpriseEnabled && (
          <div className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-pre-trophy-s" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
                  عدد المباغتة في الدرس قبل الكأس (0–5)
                </label>
                <input
                  id="set-pre-trophy-s"
                  type="number"
                  min={0}
                  max={5}
                  disabled={busy}
                  value={draft.preTrophySurpriseCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      preTrophySurpriseCount: Math.min(5, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="admin-input"
                />
              </div>

              <div>
                <label htmlFor="set-trophy-s" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
                  عدد المباغتة في الكأس الذهبي (0–5)
                </label>
                <input
                  id="set-trophy-s"
                  type="number"
                  min={0}
                  max={5}
                  disabled={busy}
                  value={draft.trophySurpriseCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      trophySurpriseCount: Math.min(5, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="admin-input"
                />
              </div>
            </div>

            <ToggleRow
              id="set-surprise-in-total"
              title="احتساب المباغتة ضمن إجمالي أسئلة الدرس"
              description="عند التفعيل يبقى إجمالي الجلسة ثابتًا (مثل 5 أسئلة فقط شاملة المباغتة). عند التعطيل تُضاف المباغتة فوق أسئلة الدرس."
              checked={draft.surpriseIncludeInTotal}
              disabled={busy}
              onChange={(checked) =>
                setDraft((p) => ({ ...p, surpriseIncludeInTotal: checked }))
              }
            />
          </div>
        )}
      </section>

      {/* Section 4: XP & Daily Goals */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
            <Target size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
              مكافآت النقاط (XP) والأهداف اليومية
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              النقاط الممنوحة عند إتمام الدرس لأول مرة وخيارات الهدف اليومي للطالب
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-lesson-xp" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              مكافأة الدرس العادي لأول مرة (0–500 XP)
            </label>
            <input
              id="set-lesson-xp"
              type="number"
              min={0}
              max={500}
              disabled={busy}
              value={draft.lessonXp}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  lessonXp: Math.min(500, Math.max(0, Number(e.target.value) || 0)),
                }))
              }
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="set-trophy-xp" className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">
              مكافأة الكأس الذهبي لأول مرة (0–1000 XP)
            </label>
            <input
              id="set-trophy-xp"
              type="number"
              min={0}
              max={1000}
              disabled={busy}
              value={draft.trophyXp}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  trophyXp: Math.min(1000, Math.max(0, Number(e.target.value) || 0)),
                }))
              }
              className="admin-input"
            />
          </div>
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-bold text-gray-700 dark:text-gray-300">
            خيارات الهدف اليومي المتاحة للطالب:
          </p>
          <div className="flex flex-wrap gap-2">
            {ALLOWED_DAILY_GOALS.map((goal) => {
              const active = draft.dailyGoalOptions.includes(goal);
              return (
                <button
                  key={goal}
                  type="button"
                  disabled={busy}
                  onClick={() => toggleGoalOption(goal)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-extrabold transition-all disabled:opacity-50 ${
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                      : "border-gray-300 bg-white text-gray-600 hover:border-emerald-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  {active && <Check size={13} />}
                  <span dir="ltr">{goal} XP</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Lesson Blueprints */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Trophy size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
              قوالب الدروس وأنماطها ({formatQuestionsCountAr(draft.questionsPerLesson)} لكل درس عادي)
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              عدّل الأسماء والأوصاف ونمط الأسئلة لكل درس. الدرس الأخير يبقى دائمًا الكأس الذهبي.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {draft.lessonBlueprints.slice(0, draft.lessonsPerStage).map((bp, idx) => {
            const isTrophy = idx === trophyIdx;
            return (
              <div
                key={`bp-${idx}`}
                className={`rounded-xl border p-4 ${
                  isTrophy
                    ? "border-amber-300 bg-amber-50/50 dark:border-amber-700/70 dark:bg-amber-950/25"
                    : "border-gray-200 bg-gray-50/50 dark:border-gray-800 dark:bg-gray-800/30"
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold ${
                        isTrophy
                          ? "bg-amber-400 text-amber-950"
                          : "bg-emerald-600 text-white"
                      }`}
                    >
                      {isTrophy ? <Trophy size={15} /> : idx + 1}
                    </span>
                    <span className="text-sm font-extrabold text-gray-900 dark:text-white">
                      {isTrophy ? "الدرس الختامي: الكأس الذهبي" : `الدرس ${idx + 1}`}
                    </span>
                    {isTrophy && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                        <ShieldCheck size={12} />
                        مثبّت في النهاية
                      </span>
                    )}
                  </div>

                  {!isTrophy && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        onClick={() => moveBlueprint(idx, -1)}
                        aria-label="تقديم الدرس لأعلى"
                        className="rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:border-emerald-400 hover:text-emerald-600 disabled:opacity-30 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === trophyIdx - 1}
                        onClick={() => moveBlueprint(idx, 1)}
                        aria-label="تأخير الدرس لأسفل"
                        className="rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:border-emerald-400 hover:text-emerald-600 disabled:opacity-30 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-gray-400">
                      الاسم المختصر (يظهر أسفل الدائرة)
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      disabled={busy}
                      value={bp.shortLabel}
                      onChange={(e) => updateBlueprint(idx, { shortLabel: e.target.value })}
                      className="admin-input"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-gray-400">
                      العنوان الكامل
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={busy}
                      value={bp.title}
                      onChange={(e) => updateBlueprint(idx, { title: e.target.value })}
                      className="admin-input"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-gray-400">
                      نمط الأسئلة
                    </label>
                    {isTrophy ? (
                      <div className="admin-input flex items-center gap-1.5 bg-amber-100/70 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                        <Trophy size={14} />
                        شامل (تدوير الأنماط الأربعة)
                      </div>
                    ) : (
                      <select
                        disabled={busy}
                        value={bp.kind}
                        onChange={(e) =>
                          updateBlueprint(idx, { kind: e.target.value as RegularLessonKind })
                        }
                        className="admin-input"
                      >
                        {REGULAR_LESSON_KINDS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label} — {opt.hint}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-gray-400">
                    وصف الدرس
                  </label>
                  <input
                    type="text"
                    maxLength={220}
                    disabled={busy}
                    value={bp.description}
                    onChange={(e) => updateBlueprint(idx, { description: e.target.value })}
                    className="admin-input"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sticky Action Bar */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur dark:border-gray-700 dark:bg-gray-900/95">
        <p className="text-xs font-bold text-gray-600 dark:text-gray-300">
          {isDirty ? (
            <span className="text-amber-600 dark:text-amber-400">
              ● توجد تعديلات غير محفوظة — اضغط حفظ لتطبيقها فورًا على الطلاب
            </span>
          ) : (
            <span className="text-emerald-600 dark:text-emerald-400">
              ✓ جميع الإعدادات محفوظة ومُطبَّقة حاليًا
            </span>
          )}
        </p>

        <div className="flex items-center gap-2">
          {isDirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(saved)}
              className="rounded-xl border border-gray-300 px-3.5 py-2 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              تراجع
            </button>
          )}

          <button
            type="button"
            disabled={busy || !isDirty}
            onClick={() => void handleSave()}
            className="admin-button inline-flex w-auto items-center gap-1.5 px-5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            {saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}
          </button>
        </div>
      </div>

      <SirajDialog {...dialog} />
      <SirajDialog {...confirmDialog} />
    </div>
  );
}