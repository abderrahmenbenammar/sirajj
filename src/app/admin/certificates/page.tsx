"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, ScrollText } from "lucide-react";
import { useLang } from "@/lib/lang-context";
import { formatDate } from "@/lib/format";
import PageHeader from "@/components/admin/PageHeader";
import { ListSkeleton } from "@/components/admin/AdminSkeleton";
import CertificatePreviewStudio from "@/components/admin/CertificatePreviewStudio";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import type { AdminCertificate } from "@/components/admin/types";

export default function AdminCertificatesPage() {
  const { t } = useLang();
  const { dialog, notify } = useSirajMessage();
  const [activeTab, setActiveTab] = useState<"preview" | "registry">("preview");
  const [certificates, setCertificates] = useState<AdminCertificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [certSearch, setCertSearch] = useState("");

  const loadCertificates = useCallback(async (query = "") => {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await fetch(`/api/admin/certificates${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
      if (!response.ok) throw new Error("load failed");
      setCertificates(await response.json());
    } catch {
      setLoadError(true);
      notify(t("تعذر تحميل الشهادات.", "Could not load certificates."), "error");
    } finally {
      setLoading(false);
    }
  }, [t, notify]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadCertificates(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [loadCertificates]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("الشهادات", "Certificates")}
        subtitle={t(
          "معاينة تصميم الشهادة الحيّة وسجل الشهادات الصادرة",
          "Live certificate design preview studio and issued certificates registry",
        )}
      />

      {/* Tabs */}
      <div className="flex flex min-w-0-wrap items-center gap-2 border-b border-gray-200 dark:border-gray-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("preview")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors border ${
            activeTab === "preview"
              ? "border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300"
              : "border-transparent bg-gray-100/70 dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
          }`}
        >
          <Eye size={15} />
          {t("استوديو معاينة الشهادة", "Certificate Preview Studio")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("registry")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors border ${
            activeTab === "registry"
              ? "border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300"
              : "border-transparent bg-gray-100/70 dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
          }`}
        >
          <ScrollText size={15} />
          {t("سجل الشهادات الصادرة", "Issued Registry")}
          {!loading && !loadError && (
            <span className="rounded-full bg-white/80 dark:bg-gray-800 px-2 py-0.5 text-[12px] font-normal text-gray-600 dark:text-gray-300">
              {certificates.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === "preview" ? (
        <CertificatePreviewStudio notify={notify} />
      ) : (
        <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-5">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void loadCertificates(certSearch);
            }}
            className="flex gap-2 mb-4"
          >
            <input
              value={certSearch}
              onChange={(e) => setCertSearch(e.target.value)}
              placeholder={t("بحث برقم الشهادة أو الاسم...", "Search by code or name...")}
              className="admin-input flex-1"
            />
            <button type="submit" className="admin-button w-auto px-6 font-medium">
              {t("بحث", "Search")}
            </button>
          </form>
          {loading ? (
            <ListSkeleton rows={5} />
          ) : loadError ? (
            <div className="text-center py-4">
              <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{t("تعذر تحميل الشهادات.", "Could not load certificates.")}</p>
              <button type="button" onClick={() => void loadCertificates(certSearch)} className="admin-button w-auto px-6 font-medium">
                {t("إعادة المحاولة", "Retry")}
              </button>
            </div>
          ) : certificates.length > 0 ? (
            <div className="space-y-2">
              {certificates.map((cert) => (
                <div key={cert.id} className="flex min-w-0 items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800 text-sm">
                  <div className="min-w-0">
                    <span className="block text-gray-900 dark:text-white truncate">
                      {cert.student.fullName} · {cert.course.titleAr}
                    </span>
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      {cert.certificateCode} · {formatDate(cert.issueDate)}
                    </span>
                  </div>
                  <span className="text-sm text-gray-500 dark:text-gray-400 shrink-0">{cert.student.email}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("لا توجد شهادات صادرة بعد.", "No certificates issued yet.")}</p>
          )}
        </div>
      )}

      <SirajDialog {...dialog} />
    </div>
  );
}