"use client";

import { useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useLang } from "@/lib/lang-context";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import { createMatn } from "@/actions/matn-actions";

export type StageOption = {
  id: string;
  title: string;
  stage: number;
};

export default function NewMatnForm({
  existingStages = [],
}: {
  existingStages?: StageOption[];
}) {
  const { t } = useLang();
  const router = useRouter();
  const { dialog, notify } = useSirajMessage();
  const endStage = existingStages.length + 1;

  const [title, setTitle] = useState("");
  const [stageOrder, setStageOrder] = useState<number>(endStage);
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting || isPending) return;
    setIsSubmitting(true);
    startTransition(async () => {
      try {
        const result = await createMatn({ title, description, sortOrder: stageOrder });
        if (result.ok) {
          notify(t("تمت إضافة المتن", "Matn added"), "success");
          router.refresh();
          router.push("/admin/mutoon");
        } else {
          notify(result.error, "error");
        }
      } catch (error) {
        console.error("ADMIN_CRUD_ERROR:", error);
        notify(t("تعذر حفظ المتن، حاول مجددًا", "Could not save the matn. Please try again."), "error");
      } finally {
        setIsSubmitting(false);
      }
    });
  };

  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-5">
      <form onSubmit={submit} className="space-y-4 max-w-xl">
        <div>
          <label htmlFor="matn-title" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("عنوان المتن", "Matn title")}
          </label>
          <input
            id="matn-title"
            required
            minLength={3}
            maxLength={200}
            value={title}
            disabled={isPending || isSubmitting}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("مثال: متن الآجرومية", "e.g. Al-Ajurrumiyyah")}
            className="admin-input"
          />
        </div>

        <div>
          <label htmlFor="matn-stage" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("المرحلة / موضع المتن في المسار", "Stage / position in path")}
          </label>
          <select
            id="matn-stage"
            value={stageOrder}
            disabled={isPending || isSubmitting}
            onChange={(e) => setStageOrder(Number(e.target.value))}
            className="admin-input"
          >
            {existingStages.map((item) => (
              <option key={item.id} value={item.stage}>
                {t(
                  `المرحلة ${item.stage} — قبل: «${item.title}»`,
                  `Stage ${item.stage} — before "${item.title}"`,
                )}
              </option>
            ))}
            <option value={endStage}>
              {existingStages.length === 0
                ? t("المرحلة 1 — أول متن في المسار", "Stage 1 — first matn in the path")
                : t(`المرحلة ${endStage} — في نهاية المسار`, `Stage ${endStage} — end of path`)}
            </option>
          </select>
          {existingStages.length > 0 && stageOrder < endStage && (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
              {t(
                "سيتم إدراج هذا المتن هنا وإزاحة المراحل التي تليه تلقائيًا بدرجة واحدة.",
                "This matn will be inserted here and subsequent stages will shift down automatically.",
              )}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="matn-description" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t("نص المتن", "Matn text")}
          </label>
          <textarea
            id="matn-description"
            rows={3}
            maxLength={20000}
            value={description}
            disabled={isPending || isSubmitting}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t(
              "انسخ ونشـر نص المتن كاملاً هنا ليتولى الذكاء الاصطناعي تحليل وإنشاء الأسئلة منه تلقائياً...",
              "Paste the full matn text here so the AI can analyze it and generate questions automatically...",
            )}
            className="admin-input"
          />
        </div>
        <button type="submit" disabled={isPending || isSubmitting} className="admin-button disabled:opacity-50">
          {isPending || isSubmitting ? t("جارٍ الحفظ...", "Saving...") : t("حفظ المتن", "Save matn")}
        </button>
      </form>
      <SirajDialog {...dialog} />
    </div>
  );
}