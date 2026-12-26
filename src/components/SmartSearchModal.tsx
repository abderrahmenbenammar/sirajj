"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type ResultType = "all" | "course" | "lesson" | "library" | "exam" | "matn";

type SearchResultItem = {
  id: string;
  type: Exclude<ResultType, "all">;
  titleAr: string;
  titleEn: string | null;
  subtitle: string | null;
  href: string;
  score: number;
};

const TYPE_LABELS: Record<ResultType, string> = {
  all: "الكل",
  course: "الدورات",
  lesson: "الدروس",
  library: "المكتبة",
  exam: "الاختبارات",
  matn: "المتون",
};

export default function SmartSearchModal() {
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<ResultType>("all");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpenEvent = () => setOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("siraj:open-search", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("siraj:open-search", onOpenEvent);
    };
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setOpen(false), 0);
    return () => window.clearTimeout(timeoutId);
  }, [pathname]);

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      const clearId = window.setTimeout(() => setResults([]), 0);
      return () => window.clearTimeout(clearId);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&type=${typeFilter}&limit=20`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: SearchResultItem[] };
        setResults(Array.isArray(data.results) ? data.results : []);
      } catch {
        // Ignore aborted or transient errors
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, typeFilter, open]);

  if (!open) return null;

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-4 pt-20 backdrop-blur-sm cursor-pointer"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="البحث الذكي في سراج"
    >
      <div
        dir="rtl"
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-emerald-500/30 bg-[#0b1318] text-slate-100 shadow-2xl cursor-default"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث في الدورات، الدروس، الاختبارات، المكتبة، أو المتون..."
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            ESC
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-slate-800/80 px-4 py-2">
          {(Object.keys(TYPE_LABELS) as ResultType[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key)}
              className={`rounded-full px-3 py-1 text-xs transition ${
                typeFilter === key
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {TYPE_LABELS[key]}
            </button>
          ))}
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              اكتب حرفين على الأقل للبحث الذكي (يدعم تجاهل الهمزات والتشكيل).
            </p>
          ) : loading ? (
            <p className="py-8 text-center text-xs text-emerald-400">جاري البحث...</p>
          ) : results.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">لا توجد نتائج مطابقة.</p>
          ) : (
            <ul className="space-y-1">
              {results.map((item) => (
                <li key={`${item.type}-${item.id}`}>
                  <button
                    type="button"
                    onClick={() => go(item.href)}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-right transition hover:bg-emerald-950/50"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">{item.titleAr}</div>
                      {item.subtitle && (
                        <div className="text-xs text-slate-400">{item.subtitle}</div>
                      )}
                    </div>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-emerald-300">
                      {TYPE_LABELS[item.type]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
