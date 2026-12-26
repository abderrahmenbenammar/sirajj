import { redirect } from "next/navigation";
import Link from "next/link";
import { BookOpen, ExternalLink, Plus } from "lucide-react";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { getMatnPathSettings } from "@/lib/matn-settings.server";
import PageHeader from "@/components/admin/PageHeader";
import AdminMatnCard from "@/components/admin/AdminMatnCard";
import AdminMutoonTabs from "@/components/admin/AdminMutoonTabs";
import type { AdminMatn } from "@/components/admin/types";

export const dynamic = "force-dynamic";

export default async function AdminMutoonPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { response } = await requireAdmin();
  if (response) redirect("/");

  const resolvedSearch = await searchParams;
  const initialTab = resolvedSearch.tab === "settings" ? "settings" : "mutoon";

  const [rows, settings] = await Promise.all([
    prisma.matn.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: {
        _count: { select: { quizzes: true } },
        quizzes: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, question: true, correctAnswer: true, type: true, options: true, lessonIndex: true },
        },
      },
    }),
    getMatnPathSettings(),
  ]);

  const mutoon: AdminMatn[] = rows.map((row, idx) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    sortOrder: idx + 1,
    quizCount: row._count.quizzes,
    quizzes: row.quizzes,
  }));

  const mutoonContent =
    mutoon.length === 0 ? (
      <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center dark:border-gray-800 dark:bg-gray-900">
        <BookOpen size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
        <p className="mt-3 font-bold text-gray-900 dark:text-white">لا توجد متون بعد</p>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          أضف أول متن لبدء بناء اختبارات الحفظ والتسميع
        </p>
        <Link
          href="/admin/mutoon/new"
          className="admin-button mx-auto mt-4 inline-flex w-auto items-center gap-1.5 px-5"
        >
          <Plus size={16} />
          إضافة متن جديد
        </Link>
      </div>
    ) : (
      <div className="space-y-4">
        {mutoon.map((matn, idx) => {
          const prevMatn = idx > 0 ? mutoon[idx - 1] : null;
          const prevVoiceQuizzes = prevMatn
            ? prevMatn.quizzes
                .filter((q) => q.type === "voice")
                .map((q) => ({ id: q.id, question: q.question, correctAnswer: q.correctAnswer }))
            : [];
          return (
            <AdminMatnCard
              key={matn.id}
              matn={matn}
              stageNumber={idx + 1}
              totalStages={mutoon.length}
              canMoveUp={idx > 0}
              canMoveDown={idx < mutoon.length - 1}
              pathSettings={settings}
              previousStageVoiceSource={
                prevMatn
                  ? { stageNumber: idx, stageTitle: prevMatn.title, quizzes: prevVoiceQuizzes }
                  : null
              }
            />
          );
        })}
      </div>
    );

  return (
    <div>
      <PageHeader
        title="إدارة المتون"
        subtitle="إدارة نصوص الحفظ وترتيب مراحلها وأسئلة التسميع وإعدادات مسار الطلاب"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/dashboard/mutoon"
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-sm font-bold text-gray-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              <ExternalLink size={15} />
              معاينة المسار
            </Link>
            <Link
              href="/admin/mutoon/new"
              className="admin-button inline-flex w-auto items-center gap-1.5 px-4"
            >
              <Plus size={16} />
              إضافة متن جديد
            </Link>
          </div>
        }
      />

      <AdminMutoonTabs
        initialTab={initialTab}
        mutoonCount={mutoon.length}
        initialSettings={settings}
        mutoonContent={mutoonContent}
      />
    </div>
  );
}