"use client";

import { useState } from "react";
import Image from "next/image";
import { useLang } from "@/lib/lang-context";
import Link from "next/link";
import { BookOpen, FileText, Search, Mic, Layers } from "lucide-react";
import type { ApiLibraryItem } from "@/lib/library-api";

function formatVolumeBadge(count: number): { ar: string; en: string } {
  if (count === 2) return { ar: "مجلدان", en: "2 vols" };
  if (count <= 10) return { ar: `${count} ملفات`, en: `${count} files` };
  return { ar: `${count} ملفًا`, en: `${count} files` };
}

export default function LibraryCard({ item }: { item: ApiLibraryItem }) {
  const { t } = useLang();
  const [broken, setBroken] = useState(false);
  const type = item.type;
  const cover = item.coverImageUrl && !broken;
  const volumeCount = item.volumeCount ?? 0;
  const volumeBadge = volumeCount > 1 ? formatVolumeBadge(volumeCount) : null;

  const getIcon = () => {
    switch (type) {
      case "book": return <BookOpen size={20} />;
      case "article": return <FileText size={20} />;
      case "research": return <Search size={20} />;
      case "lecture": return <Mic size={20} />;
      default: return <BookOpen size={20} />;
    }
  };

  const getColor = () => {
    switch (type) {
      case "book": return "from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20 text-amber-700 dark:text-amber-400";
      case "article": return "from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/20 text-blue-700 dark:text-blue-400";
      case "research": return "from-purple-50 to-violet-50 dark:from-purple-950/30 dark:to-violet-950/20 text-purple-700 dark:text-purple-400";
      case "lecture": return "from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/20 text-emerald-700 dark:text-emerald-400";
      default: return "from-gray-50 to-gray-100 dark:from-gray-800 dark:to-gray-700 text-gray-600 dark:text-gray-400";
    }
  };

  return (
    <Link href={`/library/${item.id}`} className="group block">
      <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800/60 overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-gray-200/50 dark:hover:shadow-black/20 hover:-translate-y-0.5 h-full flex flex-col">
        <div className={`relative ${cover ? "bg-gray-50 dark:bg-gray-800/40" : `bg-gradient-to-br ${getColor()} flex items-center justify-center`} ${type === "book" ? "aspect-[3/4]" : "h-32"}`}>
          {cover ? (
            <Image
              src={item.coverImageUrl ?? ""}
              alt={t(item.titleAr, item.titleEn)}
              fill
              unoptimized
              sizes="(max-width: 768px) 100vw, 33vw"
              onError={() => setBroken(true)}
              className="object-cover"
            />
          ) : (
            <div className="opacity-40">{getIcon()}</div>
          )}
          {volumeBadge && (
            <div className="absolute top-3 start-3">
              <span className="inline-flex items-center gap-1 text-sm font-medium px-2.5 py-1 rounded-lg bg-emerald-700/90 text-white backdrop-blur-sm">
                <Layers size={13} />
                {t(volumeBadge.ar, volumeBadge.en)}
              </span>
            </div>
          )}
          <div className="absolute top-3 end-3">
            <span className="text-base font-medium px-2.5 py-1 rounded-lg bg-white/85 dark:bg-gray-900/85 backdrop-blur-sm">
              {t(
                type === "book" ? "كتاب" : type === "article" ? "مقال" : type === "research" ? "بحث" : "محاضرة",
                type === "book" ? "Book" : type === "article" ? "Article" : type === "research" ? "Research" : "Lecture",
              )}
            </span>
          </div>
        </div>
        <div className="p-5 flex-1 flex flex-col">
          <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-1.5 line-clamp-2 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
            {t(item.titleAr, item.titleEn)}
          </h3>
          {item.authorName && <p className="text-base text-gray-500 dark:text-gray-400 mt-auto">{item.authorName}</p>}
        </div>
      </div>
    </Link>
  );
}