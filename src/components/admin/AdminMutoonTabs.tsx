"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { BookOpen, Settings } from "lucide-react";
import type { MatnPathSettingsDTO } from "@/lib/matn-settings";
import MatnPathSettingsPanel from "@/components/admin/MatnPathSettingsPanel";

type TabId = "mutoon" | "settings";

export default function AdminMutoonTabs({
  initialTab = "mutoon",
  mutoonCount,
  initialSettings,
  mutoonContent,
}: {
  initialTab?: TabId;
  mutoonCount: number;
  initialSettings: MatnPathSettingsDTO;
  mutoonContent: ReactNode;
}) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);

  const switchTab = (next: TabId) => {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "settings") {
        url.searchParams.set("tab", "settings");
      } else {
        url.searchParams.delete("tab");
      }
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  };

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="أقسام إدارة المتون"
        className="inline-flex w-full flex-wrap gap-1.5 rounded-2xl border border-gray-200 bg-gray-50 p-1.5 sm:w-auto dark:border-gray-800 dark:bg-gray-900/70"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mutoon"}
          onClick={() => switchTab("mutoon")}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all sm:flex-initial ${
            activeTab === "mutoon"
              ? "bg-white text-emerald-700 shadow-sm ring-1 ring-gray-200 dark:bg-gray-800 dark:text-emerald-300 dark:ring-gray-700"
              : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
          }`}
        >
          <BookOpen size={16} />
          <span>المتون والأسئلة</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
              activeTab === "mutoon"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                : "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
            }`}
          >
            {mutoonCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "settings"}
          onClick={() => switchTab("settings")}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all sm:flex-initial ${
            activeTab === "settings"
              ? "bg-white text-emerald-700 shadow-sm ring-1 ring-gray-200 dark:bg-gray-800 dark:text-emerald-300 dark:ring-gray-700"
              : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
          }`}
        >
          <Settings size={16} />
          <span>إعدادات المسار</span>
        </button>
      </div>

      {activeTab === "mutoon" ? (
        mutoonContent
      ) : (
        <MatnPathSettingsPanel
          initialSettings={initialSettings}
          totalStages={mutoonCount}
        />
      )}
    </div>
  );
}