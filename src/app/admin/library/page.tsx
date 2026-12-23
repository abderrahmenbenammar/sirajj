"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import type { FormEvent } from "react";
import {
  BookOpen,
  ExternalLink,
  FileText,
  ImagePlus,
  LibraryBig,
  Mic,
  Pencil,
  RotateCcw,
  ScrollText,
  Trash2,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import { uploadFileDirect } from "@/lib/admin-upload";
import PageHeader from "@/components/admin/PageHeader";
import {
  AdminToolbar,
  FormDrawer,
  ResponsiveCardGrid,
} from "@/components/admin/AdminUI";
import SirajDialog, { useSirajMessage } from "@/components/ui/SirajDialog";
import {
  COVER_TYPES,
  MAX_COVER_SIZE,
  type LibraryItem,
} from "@/components/admin/types";

const TYPE_OPTIONS = [
  { value: "all", ar: "الكل", en: "All", singleAr: "الكل", singleEn: "All" },
  { value: "book", ar: "كتب", en: "Books", singleAr: "كتاب", singleEn: "Book" },
  { value: "article", ar: "مقالات", en: "Articles", singleAr: "مقال", singleEn: "Article" },
  { value: "research", ar: "أبحاث", en: "Research", singleAr: "بحث", singleEn: "Research" },
  { value: "lecture", ar: "محاضرات", en: "Lectures", singleAr: "محاضرة", singleEn: "Lecture" },
] as const;

function typeIcon(type: string) {
  switch (type) {
    case "article":
      return FileText;
    case "research":
      return ScrollText;
    case "lecture":
      return Mic;
    default:
      return BookOpen;
  }
}

function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  );
}

export default function AdminLibraryPage() {
  const { t } = useLang();
  const { dialog, notify } = useSirajMessage();

  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [libraryForm, setLibraryForm] = useState({
    type: "book",
    title: "",
    author: "",
    category: "",
    description: "",
    content: "",
    mediaUrl: "",
  });
  const [libraryCoverFile, setLibraryCoverFile] = useState<File | null>(null);
  const [libraryCoverPreview, setLibraryCoverPreview] = useState<string | null>(null);
  const [libraryFile, setLibraryFile] = useState<File | null>(null);

  const [editingLibraryId, setEditingLibraryId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [libraryDraft, setLibraryDraft] = useState({
    titleAr: "",
    authorName: "",
    type: "book",
    contentUrl: "",
    coverImageUrl: null as string | null,
  });
  const [editCover, setEditCover] = useState<{
    file: File | null;
    preview: string | null;
    removeCover: boolean;
  }>({ file: null, preview: null, removeCover: false });

  const typeLabel = useCallback(
    (type: string) => {
      const found = TYPE_OPTIONS.find((opt) => opt.value === type);
      return found ? t(found.singleAr, found.singleEn) : type;
    },
    [t],
  );

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await fetch("/api/admin/library");
      if (!response.ok) throw new Error("load failed");
      setLibraryItems(await response.json());
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadLibrary(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [loadLibrary]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return libraryItems.filter((item) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (!q) return true;
      return (
        item.titleAr.toLowerCase().includes(q) ||
        (item.authorName ?? "").toLowerCase().includes(q) ||
        typeLabel(item.type).toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    });
  }, [libraryItems, searchQuery, typeFilter, typeLabel]);

  const resetAddForm = () => {
    setLibraryForm({
      type: "book",
      title: "",
      author: "",
      category: "",
      description: "",
      content: "",
      mediaUrl: "",
    });
    setLibraryFile(null);
    setLibraryCoverFile(null);
    setLibraryCoverPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const closeEditDrawer = () => {
    setEditingLibraryId("");
    setEditCover((prev) => {
      if (prev.preview) URL.revokeObjectURL(prev.preview);
      return { file: null, preview: null, removeCover: false };
    });
  };

  const openEditDrawer = (item: LibraryItem) => {
    setEditCover((prev) => {
      if (prev.preview) URL.revokeObjectURL(prev.preview);
      return { file: null, preview: null, removeCover: false };
    });
    setEditingLibraryId(item.id);
    setLibraryDraft({
      titleAr: item.titleAr,
      authorName: item.authorName ?? "",
      type: item.type,
      contentUrl: item.contentUrl,
      coverImageUrl: item.coverImageUrl ?? null,
    });
  };

  const submitLibrary = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const fileKind = libraryFile?.type.startsWith("image/")
        ? "image"
        : libraryFile?.type.startsWith("video/")
          ? "video"
          : "document";
      const mediaUrl = libraryFile
        ? await uploadFileDirect(libraryFile, fileKind)
        : libraryForm.mediaUrl;
      const coverImageUrl = libraryCoverFile
        ? await uploadFileDirect(libraryCoverFile, "image")
        : null;
      if (libraryCoverFile) {
        notify(t("تم رفع الغلاف بنجاح", "Cover uploaded successfully"), "success");
      }
      const response = await fetch("/api/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...libraryForm, mediaUrl, coverImageUrl }),
      });
      const result = await response.json().catch(() => null);
      notify(
        response.ok
          ? t("تمت إضافة عنصر المكتبة", "Library item added")
          : (result?.error ?? t("تعذر تنفيذ العملية", "Operation failed")),
        response.ok ? "success" : "error",
      );
      if (response.ok) {
        resetAddForm();
        setAddOpen(false);
        await loadLibrary();
      }
    } catch (error) {
      notify(
        error instanceof Error ? error.message : t("تعذر رفع الملف", "Could not upload file"),
        "error",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const deleteLibraryItem = async (itemId: string) => {
    if (!window.confirm(t("هل تريد حذف هذا العنصر؟", "Delete this item?"))) return;
    const response = await fetch(`/api/admin/library/${itemId}`, { method: "DELETE" });
    const result = await response.json().catch(() => null);
    notify(
      response.ok
        ? t("تم حذف العنصر", "Item deleted")
        : (result?.error ?? t("تعذر الحذف", "Could not delete")),
      response.ok ? "success" : "error",
    );
    if (response.ok) {
      if (editingLibraryId === itemId) closeEditDrawer();
      await loadLibrary();
    }
  };

  const saveLibraryEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingLibraryId || savingEdit) return;
    setSavingEdit(true);
    try {
      let coverImageUrl: string | null | undefined;
      if (editCover.file) {
        coverImageUrl = await uploadFileDirect(editCover.file, "image");
        notify(t("تم رفع الغلاف بنجاح", "Cover uploaded successfully"), "success");
      } else if (editCover.removeCover) {
        coverImageUrl = "";
      } else {
        coverImageUrl = libraryDraft.coverImageUrl ?? undefined;
      }
      const response = await fetch(`/api/admin/library/${editingLibraryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titleAr: libraryDraft.titleAr,
          authorName: libraryDraft.authorName || null,
          type: libraryDraft.type,
          contentUrl: libraryDraft.contentUrl,
          coverImageUrl,
        }),
      });
      const result = await response.json().catch(() => null);
      notify(
        response.ok
          ? t("تم حفظ العنصر", "Item saved")
          : (result?.error ?? t("تعذر الحفظ", "Could not save")),
        response.ok ? "success" : "error",
      );
      if (response.ok) {
        closeEditDrawer();
        await loadLibrary();
      }
    } catch (error) {
      notify(
        error instanceof Error ? error.message : t("تعذر رفع الصورة", "Could not upload image"),
        "error",
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const pickLibraryCover = (file: File | null) => {
    setLibraryCoverPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setLibraryCoverFile(null);
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) {
      notify(t("نوع الملف غير مدعوم", "File type not supported"), "error");
      return;
    }
    if (file.size > MAX_COVER_SIZE) {
      notify(
        t("حجم الملف غير صالح (بحد أقصى 10 ميجابايت)", "Invalid file size (max 10MB)"),
        "error",
      );
      return;
    }
    setLibraryCoverFile(file);
    setLibraryCoverPreview(URL.createObjectURL(file));
  };

  const pickEditCover = (file: File | null) => {
    setEditCover((prev) => {
      if (prev.preview) URL.revokeObjectURL(prev.preview);
      return { file: null, preview: null, removeCover: false };
    });
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) {
      notify(t("نوع الملف غير مدعوم", "File type not supported"), "error");
      return;
    }
    if (file.size > MAX_COVER_SIZE) {
      notify(
        t("حجم الملف غير صالح (بحد أقصى 10 ميجابايت)", "Invalid file size (max 10MB)"),
        "error",
      );
      return;
    }
    setEditCover({ file, preview: URL.createObjectURL(file), removeCover: false });
  };

  const activeEditCover =
    editCover.preview ?? (!editCover.removeCover ? libraryDraft.coverImageUrl : null);

  return (
    <div className="min-w-0">
      <PageHeader
        title={t("المكتبة", "Library")}
        subtitle={t(
          `إدارة عناصر مكتبة سراج (${libraryItems.length})`,
          `Manage Siraj library items (${libraryItems.length})`,
        )}
      />

      <AdminToolbar
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t("ابحث بالعنوان أو المؤلف...", "Search by title or author...")}
        filters={
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {TYPE_OPTIONS.map((opt) => {
              const active = typeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTypeFilter(opt.value)}
                  className={`min-h-10 px-3 rounded-xl text-xs sm:text-sm font-medium transition-colors border ${
                    active
                      ? "bg-emerald-600 border-emerald-600 text-white"
                      : "bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                  }`}
                >
                  {t(opt.ar, opt.en)}
                </button>
              );
            })}
          </div>
        }
        primaryActionLabel={t("إضافة عنصر", "Add item")}
        onPrimaryAction={() => setAddOpen(true)}
      />

      {loading ? (
        <ResponsiveCardGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="flex flex-row sm:flex-col gap-3 p-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 animate-pulse"
            >
              <div className="w-20 aspect-[3/4] sm:w-full rounded-xl bg-gray-200 dark:bg-gray-800 shrink-0" />
              <div className="flex-1 min-w-0 space-y-2 py-1">
                <div className="h-4 w-3/4 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-3 w-1/2 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-8 w-full rounded-lg bg-gray-200 dark:bg-gray-800 mt-4" />
              </div>
            </div>
          ))}
        </ResponsiveCardGrid>
      ) : loadError ? (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center">
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
            {t("تعذر تحميل عناصر المكتبة.", "Could not load library items.")}
          </p>
          <button
            type="button"
            onClick={() => void loadLibrary()}
            className="admin-button w-auto px-6"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>{t("إعادة المحاولة", "Retry")}</span>
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 p-8 sm:p-12 text-center">
          <LibraryBig className="w-10 h-10 mx-auto text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {libraryItems.length === 0
              ? t("لا توجد عناصر في المكتبة بعد.", "No library items added yet.")
              : t("لا توجد نتائج مطابقة للبحث.", "No items match your filter.")}
          </p>
          {libraryItems.length === 0 ? (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="admin-button w-auto px-6 mt-4"
            >
              <LibraryBig className="w-4 h-4 shrink-0" />
              <span>{t("إضافة أول عنصر", "Add first item")}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setTypeFilter("all");
              }}
              className="mt-4 inline-flex items-center justify-center min-h-10 px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              {t("إلغاء التصفية", "Clear filters")}
            </button>
          )}
        </div>
      ) : (
        <ResponsiveCardGrid>
          {filteredItems.map((item) => {
            const Icon = typeIcon(item.type);
            const canOpen = Boolean(item.contentUrl && isSafeHref(item.contentUrl));
            return (
              <article
                key={item.id}
                className="flex flex-row sm:flex-col h-full min-w-0 overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-xs hover:shadow-md transition-shadow"
              >
                <div className="relative w-24 sm:w-full aspect-[3/4] shrink-0 bg-gray-100 dark:bg-gray-800 overflow-hidden">
                  {item.coverImageUrl ? (
                    <Image
                      src={item.coverImageUrl}
                      alt={item.titleAr}
                      fill
                      unoptimized
                      sizes="(max-width: 639px) 96px, (max-width: 1023px) 50vw, 25vw"
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-gray-400">
                      <Icon className="w-7 h-7" />
                    </div>
                  )}
                  <span className="hidden sm:inline-flex items-center gap-1 absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white/95 dark:bg-gray-950/90 text-gray-800 dark:text-gray-100 shadow-xs">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{typeLabel(item.type)}</span>
                  </span>
                </div>

                <div className="flex flex-col flex-1 min-w-0 p-3 sm:p-4 gap-2">
                  <div className="min-w-0 space-y-1">
                    <span className="sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{typeLabel(item.type)}</span>
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white leading-snug line-clamp-2 break-words">
                      {item.titleAr}
                    </h3>
                    {item.authorName && (
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 truncate">
                        {item.authorName}
                      </p>
                    )}
                  </div>

                  <div className="mt-auto pt-2 flex flex-wrap items-center gap-1.5 border-t border-gray-100 dark:border-gray-800">
                    {canOpen && (
                      <a
                        href={item.contentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-10 px-2.5 rounded-xl text-xs sm:text-sm font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{t("عرض", "View")}</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditDrawer(item)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-10 px-2.5 rounded-xl text-xs sm:text-sm font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      <span>{t("تعديل", "Edit")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteLibraryItem(item.id)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-10 px-2.5 rounded-xl text-xs sm:text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors ms-auto"
                      aria-label={t("حذف", "Delete")}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">{t("حذف", "Delete")}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </ResponsiveCardGrid>
      )}

      {/* Add Item Drawer */}
      <FormDrawer
        open={addOpen}
        title={t("إضافة عنصر للمكتبة", "Add library item")}
        subtitle={t("كتاب أو مقال أو بحث أو محاضرة", "Book, article, research paper, or lecture")}
        closeLabel={t("إغلاق", "Close")}
        onClose={() => setAddOpen(false)}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              form="add-library-form"
              disabled={submitting}
              className="admin-button sm:w-auto sm:px-7 disabled:opacity-60"
            >
              <LibraryBig className="w-4 h-4 shrink-0" />
              <span>
                {submitting
                  ? t("جارٍ الحفظ...", "Saving...")
                  : t("حفظ عنصر المكتبة", "Save library item")}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="add-library-form"
          onSubmit={(e) => void submitLibrary(e)}
          className="space-y-4 min-w-0"
        >
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("النوع", "Type")}
            </label>
            <select
              value={libraryForm.type}
              onChange={(e) => setLibraryForm({ ...libraryForm, type: e.target.value })}
              className="admin-input"
            >
              <option value="book">{t("كتاب", "Book")}</option>
              <option value="article">{t("مقال", "Article")}</option>
              <option value="research">{t("بحث", "Research")}</option>
              <option value="lecture">{t("محاضرة", "Lecture")}</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("العنوان", "Title")}
            </label>
            <input
              required
              placeholder={t("أدخل عنوان العنصر", "Enter item title")}
              value={libraryForm.title}
              onChange={(e) => setLibraryForm({ ...libraryForm, title: e.target.value })}
              className="admin-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                {t("المؤلف أو المحاضر", "Author or speaker")}
              </label>
              <input
                placeholder={t("اسم المؤلف", "Author name")}
                value={libraryForm.author}
                onChange={(e) => setLibraryForm({ ...libraryForm, author: e.target.value })}
                className="admin-input"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                {t("التصنيف", "Category")}
              </label>
              <input
                placeholder={t("مثال: العقيدة", "e.g. Creed")}
                value={libraryForm.category}
                onChange={(e) => setLibraryForm({ ...libraryForm, category: e.target.value })}
                className="admin-input"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("صورة الغلاف", "Cover image")}
            </p>
            {libraryCoverPreview ? (
              <div className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                <div className="relative w-20 aspect-[3/4] rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 shrink-0">
                  <Image
                    src={libraryCoverPreview}
                    alt={t("معاينة الغلاف", "Cover preview")}
                    fill
                    unoptimized
                    sizes="80px"
                    className="object-cover"
                  />
                </div>
                <div className="flex flex-col gap-2 min-w-0">
                  <label className="inline-flex items-center justify-center min-h-10 text-sm px-3 rounded-xl cursor-pointer bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 w-fit">
                    {t("استبدال الصورة", "Replace image")}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => pickLibraryCover(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => pickLibraryCover(null)}
                    className="inline-flex items-center justify-center min-h-10 text-sm px-3 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 w-fit"
                  >
                    {t("حذف الصورة", "Remove image")}
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-5 cursor-pointer text-gray-500 dark:text-gray-400 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
                <ImagePlus className="w-6 h-6" />
                <span className="text-sm text-center">
                  {t("اختر صورة للغلاف (JPG، PNG، WEBP)", "Choose a cover image (JPG, PNG, WEBP)")}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => pickLibraryCover(e.target.files?.[0] ?? null)}
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("رابط الملف أو المحتوى", "Content or media URL")}
            </label>
            <input
              placeholder="https://..."
              value={libraryForm.mediaUrl}
              onChange={(e) => setLibraryForm({ ...libraryForm, mediaUrl: e.target.value })}
              className="admin-input"
              dir="ltr"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("أو ارفع ملفًا", "Or upload a file")}
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf,text/plain"
              onChange={(e) => setLibraryFile(e.target.files?.[0] ?? null)}
              className="admin-input file:me-3 file:rounded-lg file:border-0 file:bg-emerald-50 dark:file:bg-emerald-950/50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-emerald-700 dark:file:text-emerald-300"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("الوصف أو المحتوى", "Description or content")}
            </label>
            <textarea
              placeholder={t("وصف موجز للمحتوى...", "Brief description...")}
              value={libraryForm.content}
              onChange={(e) => setLibraryForm({ ...libraryForm, content: e.target.value })}
              className="admin-input min-h-28"
            />
          </div>
        </form>
      </FormDrawer>

      {/* Edit Item Drawer */}
      <FormDrawer
        open={Boolean(editingLibraryId)}
        title={t("تعديل عنصر المكتبة", "Edit library item")}
        subtitle={libraryDraft.titleAr || undefined}
        closeLabel={t("إغلاق", "Close")}
        onClose={closeEditDrawer}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={closeEditDrawer}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              form="edit-library-form"
              disabled={savingEdit}
              className="admin-button sm:w-auto sm:px-7 disabled:opacity-60"
            >
              <span>
                {savingEdit ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save changes")}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="edit-library-form"
          onSubmit={(e) => void saveLibraryEdit(e)}
          className="space-y-4 min-w-0"
        >
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("النوع", "Type")}
            </label>
            <select
              value={libraryDraft.type}
              onChange={(e) => setLibraryDraft({ ...libraryDraft, type: e.target.value })}
              className="admin-input"
            >
              <option value="book">{t("كتاب", "Book")}</option>
              <option value="article">{t("مقال", "Article")}</option>
              <option value="research">{t("بحث", "Research")}</option>
              <option value="lecture">{t("محاضرة", "Lecture")}</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("العنوان", "Title")}
            </label>
            <input
              required
              value={libraryDraft.titleAr}
              onChange={(e) => setLibraryDraft({ ...libraryDraft, titleAr: e.target.value })}
              className="admin-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("المؤلف أو المحاضر", "Author or speaker")}
            </label>
            <input
              value={libraryDraft.authorName}
              onChange={(e) => setLibraryDraft({ ...libraryDraft, authorName: e.target.value })}
              placeholder={t("المؤلف", "Author")}
              className="admin-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("رابط المحتوى", "Content URL")}
            </label>
            <input
              value={libraryDraft.contentUrl}
              onChange={(e) => setLibraryDraft({ ...libraryDraft, contentUrl: e.target.value })}
              className="admin-input"
              dir="ltr"
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t("صورة الغلاف", "Cover image")}
            </p>
            <div className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
              {activeEditCover ? (
                <div className="relative w-20 aspect-[3/4] rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 shrink-0">
                  <Image
                    src={activeEditCover}
                    alt={t("الغلاف الحالي", "Current cover")}
                    fill
                    unoptimized
                    sizes="80px"
                    className="object-cover"
                  />
                </div>
              ) : (
                <div className="w-20 aspect-[3/4] rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-400 shrink-0">
                  <ImagePlus className="w-5 h-5" />
                </div>
              )}

              <div className="flex flex-col gap-2 min-w-0">
                <label className="inline-flex items-center justify-center min-h-10 text-sm px-3 rounded-xl cursor-pointer bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 w-fit">
                  {t(
                    activeEditCover ? "استبدال الصورة" : "اختر صورة",
                    activeEditCover ? "Replace image" : "Choose image",
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => pickEditCover(e.target.files?.[0] ?? null)}
                  />
                </label>
                {activeEditCover && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditCover((prev) => {
                        if (prev.preview) URL.revokeObjectURL(prev.preview);
                        return { file: null, preview: null, removeCover: true };
                      })
                    }
                    className="inline-flex items-center justify-center min-h-10 text-sm px-3 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 w-fit"
                  >
                    {t("حذف الصورة", "Remove image")}
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </FormDrawer>

      <SirajDialog {...dialog} />
    </div>
  );
}