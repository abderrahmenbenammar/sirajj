"use client";

import { use, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useLang } from "@/lib/lang-context";
import { formatDate } from "@/lib/format";
import { fetchLibraryItem, type ApiLibraryItem } from "@/lib/library-api";
import { BookOpen, FileText, Search, Mic, User, Calendar, ExternalLink, Layers, HardDrive } from "lucide-react";
import SirajLoading from "@/components/ui/SirajLoading";

const TYPE_META: Record<string, { label: string; labelEn: string; icon: React.ReactNode; badge: string }> = {
  book: { label: "كتاب", labelEn: "Book", icon: <BookOpen size={14} />, badge: "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400" },
  article: { label: "مقال", labelEn: "Article", icon: <FileText size={14} />, badge: "bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400" },
  research: { label: "بحث علمي", labelEn: "Research", icon: <Search size={14} />, badge: "bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-400" },
  lecture: { label: "محاضرة", labelEn: "Lecture", icon: <Mic size={14} />, badge: "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400" },
};

function formatSize(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

function formatVolumeCountLabel(count: number): { ar: string; en: string } {
  if (count === 2) return { ar: "ملفان / مجلدان", en: "2 volumes" };
  if (count <= 10) return { ar: `${count} ملفات`, en: `${count} volumes` };
  return { ar: `${count} ملفًا`, en: `${count} volumes` };
}

export default function LibraryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useLang();
  const [item, setItem] = useState<ApiLibraryItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [coverBroken, setCoverBroken] = useState(false);

  useEffect(() => {
    setCoverBroken(false);
    fetchLibraryItem(id)
      .then((data) => {
        if (!data) setMissing(true);
        else setItem(data);
      })
      .catch(() => setMissing(true))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <SirajLoading />;
  }

  if (missing || !item) {
    return (
      <div className="py-20 text-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">
          {t("العنصر غير موجود", "Item not found")}
        </h1>
        <Link href="/library" className="text-emerald-700 dark:text-emerald-400 hover:underline">
          {t("العودة للمكتبة", "Back to library")}
        </Link>
      </div>
    );
  }

  const meta = TYPE_META[item.type] ?? TYPE_META.book;
  const volumes = item.volumes ?? [];
  const hasMultiVolumes = volumes.length > 1;
  const primaryUrl = volumes[0]?.fileUrl || item.contentUrl || "";
  const totalPages = volumes.reduce((sum, v) => sum + (v.pages ?? 0), 0);
  const totalBytes = volumes.reduce((sum, v) => sum + (v.sizeBytes ?? 0), 0);
  const totalSizeLabel = formatSize(totalBytes);
  const volumeLabel = hasMultiVolumes ? formatVolumeCountLabel(volumes.length) : null;

  return (
    <div className="py-12 sm:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-base text-gray-500 dark:text-gray-400 mb-8 flex-wrap">
          <Link href="/library" className="hover:text-emerald-600 dark:hover:text-emerald-400">{t("المكتبة", "Library")}</Link>
          <span>/</span>
          <span className="text-gray-900 dark:text-white">{t(item.titleAr, item.titleEn)}</span>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 overflow-hidden">
          <div className="p-6 sm:p-10">
            <div className="flex flex-col md:flex-row gap-8 items-start">
              {item.coverImageUrl && !coverBroken && (
                <div className="relative w-44 sm:w-52 md:w-56 shrink-0 aspect-[3/4] rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 mx-auto md:mx-0 shadow-sm">
                  <Image
                    src={item.coverImageUrl}
                    alt={t(item.titleAr, item.titleEn)}
                    fill
                    unoptimized
                    sizes="(max-width: 768px) 220px, 240px"
                    onError={() => setCoverBroken(true)}
                    className="object-cover"
                  />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <span className={`text-base font-medium px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5 mb-4 ${meta.badge}`}>
                  {meta.icon} {t(meta.label, meta.labelEn)}
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-4" style={{ fontFamily: "'Noto Naskh Arabic', serif" }}>
                  {t(item.titleAr, item.titleEn)}
                </h1>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-base text-gray-500 dark:text-gray-400 mb-6">
                  {item.authorName && (
                    <span className="flex items-center gap-1.5"><User size={15} /> {item.authorName}</span>
                  )}
                  {item.publishedAt && (
                    <span className="flex items-center gap-1.5"><Calendar size={15} /> {formatDate(item.publishedAt)}</span>
                  )}
                  {volumeLabel && (
                    <span className="flex items-center gap-1.5"><Layers size={15} /> {t(volumeLabel.ar, volumeLabel.en)}</span>
                  )}
                  {totalPages > 0 && (
                    <span className="flex items-center gap-1.5"><FileText size={15} /> {t(`${totalPages.toLocaleString("en-US")} صفحة`, `${totalPages.toLocaleString("en-US")} pages`)}</span>
                  )}
                  {totalSizeLabel && (
                    <span className="flex items-center gap-1.5"><HardDrive size={15} /> {totalSizeLabel}</span>
                  )}
                </div>

                {(item.descriptionAr || item.descriptionEn) && (
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed mb-8">
                    {t(item.descriptionAr ?? "", item.descriptionEn ?? "")}
                  </p>
                )}

                {primaryUrl && (
                  <a
                    href={primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-colors"
                  >
                    <ExternalLink size={16} />
                    {hasMultiVolumes
                      ? t("فتح أول ملف (PDF)", "Open first file (PDF)")
                      : volumes.length === 1
                        ? t("فتح الكتاب (PDF)", "Open book (PDF)")
                        : t("فتح المحتوى", "Open content")}
                  </a>
                )}
              </div>
            </div>

            {hasMultiVolumes && (
              <div className="mt-10 pt-8 border-t border-gray-200/70 dark:border-gray-800/70">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  <Layers size={19} className="text-emerald-700 dark:text-emerald-400" />
                  {t(`قائمة الملفات والمجلدات (${volumes.length})`, `Volumes & Files (${volumes.length})`)}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {volumes.map((v) => {
                    const sizeText = formatSize(v.sizeBytes);
                    return (
                      <a
                        key={v.id}
                        href={v.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center justify-between gap-3 p-4 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-emerald-500/70 dark:hover:border-emerald-500/60 bg-gray-50/50 dark:bg-gray-800/30 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors truncate">
                            {t(v.titleAr, v.titleEn)}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-gray-500 dark:text-gray-400 mt-1">
                            {v.pages ? <span>{t(`${v.pages.toLocaleString("en-US")} صفحة`, `${v.pages.toLocaleString("en-US")} pages`)}</span> : null}
                            {sizeText ? <span>{sizeText}</span> : null}
                          </div>
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                          <ExternalLink size={15} />
                          PDF
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}