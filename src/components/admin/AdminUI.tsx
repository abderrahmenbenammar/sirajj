"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Award,
  BookOpen,
  CalendarCheck,
  FileQuestion,
  FolderTree,
  HelpCircle,
  LayoutDashboard,
  LibraryBig,
  Mail,
  MoreHorizontal,
  Newspaper,
  Plus,
  ScrollText,
  Search,
  Settings,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

export type TranslateFn = (ar: string, en: string) => string;

export interface AdminNavItem {
  href: string;
  labelAr: string;
  labelEn: string;
  icon: LucideIcon;
}

export interface AdminNavGroup {
  id: string;
  titleAr?: string;
  titleEn?: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "overview",
    items: [
      { href: "/admin", labelAr: "الرئيسية", labelEn: "Overview", icon: LayoutDashboard },
    ],
  },
  {
    id: "content",
    titleAr: "المحتوى التعليمي",
    titleEn: "Content",
    items: [
      { href: "/admin/courses", labelAr: "الدورات", labelEn: "Courses", icon: BookOpen },
      { href: "/admin/library", labelAr: "المكتبة", labelEn: "Library", icon: LibraryBig },
      { href: "/admin/mutoon", labelAr: "المتون", labelEn: "Mutoon", icon: ScrollText },
      { href: "/admin/exams", labelAr: "الاختبارات", labelEn: "Exams", icon: FileQuestion },
      { href: "/admin/categories", labelAr: "التصنيفات", labelEn: "Categories", icon: FolderTree },
    ],
  },
  {
    id: "engagement",
    titleAr: "الطلاب والتفاعل",
    titleEn: "Learners",
    items: [
      { href: "/admin/users", labelAr: "المستخدمون", labelEn: "Users", icon: Users },
      { href: "/admin/attendance", labelAr: "الحضور", labelEn: "Attendance", icon: CalendarCheck },
      { href: "/admin/notifications", labelAr: "إشعارات الحلقات", labelEn: "Notifications", icon: Bell },
      { href: "/admin/certificates", labelAr: "الشهادات", labelEn: "Certificates", icon: Award },
      { href: "/admin/contact", labelAr: "الرسائل", labelEn: "Messages", icon: Mail },
      { href: "/admin/faqs", labelAr: "الأسئلة الشائعة", labelEn: "FAQs", icon: HelpCircle },
      { href: "/admin/newsletter", labelAr: "النشرة", labelEn: "Newsletter", icon: Newspaper },
    ],
  },
  {
    id: "system",
    titleAr: "النظام",
    titleEn: "System",
    items: [
      { href: "/admin/settings", labelAr: "الإعدادات", labelEn: "Settings", icon: Settings },
    ],
  },
];

const MOBILE_PRIMARY_ITEMS: AdminNavItem[] = [
  { href: "/admin", labelAr: "الرئيسية", labelEn: "Home", icon: LayoutDashboard },
  { href: "/admin/courses", labelAr: "الدورات", labelEn: "Courses", icon: BookOpen },
  { href: "/admin/library", labelAr: "المكتبة", labelEn: "Library", icon: LibraryBig },
  { href: "/admin/mutoon", labelAr: "المتون", labelEn: "Mutoon", icon: ScrollText },
];

export function isAdminRouteActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminBottomNav({
  t,
  onOpenMore,
}: {
  t: TranslateFn;
  onOpenMore: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("التنقّل السريع للإدارة", "Quick admin navigation")}
      className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-950/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-16 max-w-full">
        {MOBILE_PRIMARY_ITEMS.map(({ href, labelAr, labelEn, icon: Icon }) => {
          const active = isAdminRouteActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-w-0 px-1 text-[11px] font-medium transition-colors ${
                active
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100"
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="truncate max-w-full">{t(labelAr, labelEn)}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onOpenMore}
          className="flex flex-col items-center justify-center gap-1 min-w-0 px-1 text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition-colors"
        >
          <MoreHorizontal className="w-5 h-5 shrink-0" />
          <span className="truncate max-w-full">{t("المزيد", "More")}</span>
        </button>
      </div>
    </nav>
  );
}

export function FormDrawer({
  open,
  title,
  subtitle,
  closeLabel,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  closeLabel: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 flex flex-col w-full sm:max-w-xl h-dvh bg-white dark:bg-gray-900 sm:border-s border-gray-200 dark:border-gray-800 shadow-2xl">
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-gray-800 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {children}
        </div>

        {footer && (
          <div className="shrink-0 px-4 sm:px-6 py-3 border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters,
  primaryActionLabel,
  onPrimaryAction,
}: {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  filters?: ReactNode;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5 min-w-0">
      <div className="relative flex-1 min-w-0">
        <Search className="w-4 h-4 text-gray-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
        <input
          type="search"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full min-w-0 min-h-11 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 ps-10 pe-3 text-base sm:text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
        />
      </div>

      {filters && (
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {filters}
        </div>
      )}

      {primaryActionLabel && onPrimaryAction && (
        <button
          type="button"
          onClick={onPrimaryAction}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{primaryActionLabel}</span>
        </button>
      )}
    </div>
  );
}

export function ResponsiveCardGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 min-w-0">
      {children}
    </div>
  );
}