"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Bell,
  Award,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LibraryBig,
  Mail,
  Menu,
  ScrollText,
  Send,
  Settings,
  Tags,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import SirajLoading from "@/components/ui/SirajLoading";
import { AdminBottomNav } from "./AdminUI";

type NavItem = { href: string; ar: string; en: string; icon: LucideIcon };
type NavBlock = { labelAr: string | null; labelEn: string | null; items: NavItem[] };

const NAV: NavBlock[] = [
  { labelAr: null, labelEn: null, items: [{ href: "/admin", ar: "الرئيسية", en: "Home", icon: LayoutDashboard }] },
  {
    labelAr: "المحتوى",
    labelEn: "Content",
    items: [
      { href: "/admin/courses", ar: "الدورات", en: "Courses", icon: BookOpen },
      { href: "/admin/exams", ar: "الاختبارات", en: "Exams", icon: GraduationCap },
      { href: "/admin/attendance", ar: "الحضور", en: "Attendance", icon: ClipboardCheck },
      { href: "/admin/notifications", ar: "إشعارات الحلقات", en: "Notifications", icon: Bell },
      { href: "/admin/categories", ar: "التصنيفات", en: "Categories", icon: Tags },
      { href: "/admin/library", ar: "المكتبة", en: "Library", icon: LibraryBig },
      { href: "/admin/mutoon", ar: "المتون", en: "Mutoon", icon: ScrollText },
    ],
  },
  {
    labelAr: null,
    labelEn: null,
    items: [
      { href: "/admin/users", ar: "المستخدمون", en: "Users", icon: Users },
      { href: "/admin/certificates", ar: "الشهادات", en: "Certificates", icon: Award },
    ],
  },
  {
    labelAr: "التواصل",
    labelEn: "Contact",
    items: [
      { href: "/admin/contact", ar: "الرسائل", en: "Messages", icon: Mail },
      { href: "/admin/newsletter", ar: "النشرة البريدية", en: "Newsletter", icon: Send },
      { href: "/admin/faqs", ar: "الأسئلة الشائعة", en: "FAQs", icon: HelpCircle },
    ],
  },
  {
    labelAr: null,
    labelEn: null,
    items: [{ href: "/admin/settings", ar: "الإعدادات", en: "Settings", icon: Settings }],
  },
];

function pageTitle(pathname: string, t: (ar: string, en: string) => string): string {
  if (pathname === "/admin") return t("الرئيسية", "Home");
  if (pathname === "/admin/courses") return t("الدورات", "Courses");
  if (pathname.startsWith("/admin/courses/")) return t("تعديل الدورة", "Edit course");
  if (pathname === "/admin/exams") return t("الاختبارات", "Exams");
  if (pathname === "/admin/attendance") return t("الحضور", "Attendance");
  if (pathname === "/admin/notifications" || pathname.startsWith("/admin/notifications/")) return t("إشعارات الحلقات", "Notifications");
  if (pathname.startsWith("/admin/attendance/")) return t("تقرير الحضور", "Attendance report");
  if (pathname === "/admin/users") return t("المستخدمون", "Users");
  if (pathname === "/admin/certificates") return t("الشهادات", "Certificates");
  if (pathname === "/admin/library") return t("المكتبة", "Library");
  if (pathname === "/admin/mutoon") return t("المتون", "Mutoon");
  if (pathname.startsWith("/admin/mutoon/")) return t("إضافة متن", "New matn");
  if (pathname === "/admin/categories") return t("التصنيفات", "Categories");
  if (pathname === "/admin/contact") return t("الرسائل", "Messages");
  if (pathname === "/admin/newsletter") return t("النشرة البريدية", "Newsletter");
  if (pathname === "/admin/faqs") return t("الأسئلة الشائعة", "FAQs");
  if (pathname === "/admin/settings") return t("الإعدادات", "Settings");
  return t("لوحة الإدارة", "Admin");
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const { t } = useLang();
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      try {
        if (localStorage.getItem("siraj-admin-sidebar") === "collapsed") setCollapsed(true);
      } catch {
        /* storage unavailable — keep expanded */
      }
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      try {
        localStorage.setItem("siraj-admin-sidebar", current ? "expanded" : "collapsed");
      } catch {
        /* ignore */
      }
      return !current;
    });
  };

  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated") {
      router.replace("/auth/login?admin=1");
      return;
    }
    if (session?.user?.role && session.user.role !== "ADMIN") router.replace("/");
  }, [status, session, router]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setMobileOpen(false), 0);
    return () => window.clearTimeout(timeoutId);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  if (status === "loading") {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-gray-50 dark:bg-gray-950">
        <SirajLoading />
      </div>
    );
  }
  if (session?.user?.role !== "ADMIN") return null;

  const adminName = session.user.name ?? session.user.email ?? "";
  const adminInitial = (adminName.trim().charAt(0) || "م").toUpperCase();

  const renderSidebarBody = (isMobile: boolean) => {
    const isCollapsed = !isMobile && collapsed;
    return (
      <div className="flex flex-col min-w-0 h-full">
        {!isMobile && (
          <div className={`flex items-center gap-2.5 px-4 pt-5 pb-4 shrink-0 ${isCollapsed ? "justify-center px-2" : ""}`}>
            <Link href="/admin" className="flex items-center gap-2.5 min-w-0" aria-label={t("لوحة الإدارة", "Admin")}>
              <span className="shrink-0 w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-lg font-bold shadow-sm">
                س
              </span>
              {!isCollapsed && (
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-gray-900 dark:text-white leading-tight truncate">
                    {t("سراج", "Siraj")}
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 leading-tight truncate">
                    {t("لوحة الإدارة", "Admin panel")}
                  </span>
                </span>
              )}
            </Link>
          </div>
        )}

        <nav
          className={`flex-1 min-h-0 overflow-y-auto px-3 pb-4 space-y-4 ${isMobile ? "pt-3" : ""}`}
          aria-label={t("تنقل الإدارة", "Admin navigation")}
        >
          {NAV.map((block, bi) => (
            <div key={bi}>
              {block.labelAr && !isCollapsed && (
                <p className="px-3 mb-1.5 text-xs font-semibold text-gray-400 dark:text-gray-500">
                  {t(block.labelAr, block.labelEn ?? "")}
                </p>
              )}
              <ul className="space-y-1">
                {block.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={t(item.ar, item.en)}
                        onClick={isMobile ? () => setMobileOpen(false) : undefined}
                        className={`flex items-center gap-2.5 min-h-11 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                          isCollapsed ? "justify-center px-0" : ""
                        } ${
                          active
                            ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-200/70 dark:ring-emerald-800/60"
                            : "text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                        }`}
                      >
                        <Icon size={18} className="shrink-0" />
                        {!isCollapsed && <span className="truncate">{t(item.ar, item.en)}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {!isMobile && (
          <div className="p-3 border-t border-gray-200 dark:border-gray-800 shrink-0">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="flex w-full items-center justify-center gap-2 min-h-10 rounded-xl px-3 py-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors duration-150"
              aria-label={t("طي القائمة", "Collapse menu")}
            >
              {isCollapsed ? (
                <ChevronsRight size={16} className="rtl:rotate-180" />
              ) : (
                <ChevronsLeft size={16} className="rtl:rotate-180" />
              )}
              {!isCollapsed && <span>{t("تصغير", "Collapse")}</span>}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      dir={t("rtl", "ltr")}
      className="siraj-admin-root min-h-[calc(100dvh_-_4rem_-_env(safe-area-inset-top))] lg:min-h-[calc(100dvh_-_4.5rem_-_env(safe-area-inset-top))] w-full overflow-x-clip bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 lg:flex lg:items-start"
    >
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 lg:self-start lg:sticky lg:top-[calc(4.5rem_+_env(safe-area-inset-top))] lg:h-[calc(100dvh_-_4.5rem_-_env(safe-area-inset-top))] z-30 bg-white dark:bg-gray-900 border-e border-gray-200 dark:border-gray-800 transition-[width] duration-200 overflow-x-clip ${
          collapsed ? "lg:w-20" : "lg:w-64"
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("قائمة الإدارة", "Admin menu")}
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 start-0 z-10 flex flex-col w-[min(19rem,86vw)] max-w-[86vw] h-dvh bg-white dark:bg-gray-900 border-e border-gray-200 dark:border-gray-800 shadow-2xl overflow-x-clip pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-200 dark:border-gray-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0 w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-base font-bold">
                  س
                </span>
                <span className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
                  {t("سراج — الإدارة", "Siraj Admin")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label={t("إغلاق القائمة", "Close menu")}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 shrink-0 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderSidebarBody(true)}
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="w-full min-w-0 lg:flex-1">
        <header className="sticky top-[calc(4rem_+_env(safe-area-inset-top))] lg:top-[calc(4.5rem_+_env(safe-area-inset-top))] z-30 h-16 bg-white/95 dark:bg-gray-950/95 backdrop-blur border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-center justify-between gap-2 sm:gap-3 h-full px-3 sm:px-6 lg:px-8 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={t("فتح القائمة", "Open menu")}
                className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 shrink-0 transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 truncate min-w-0">
                {pageTitle(pathname, t)}
              </h1>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden sm:inline-block text-sm font-medium text-gray-700 dark:text-gray-300 max-w-48 truncate">
                {adminName}
              </span>
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-emerald-600 text-white text-sm font-bold shrink-0"
              >
                {adminInitial}
              </span>
            </div>
          </div>
        </header>

        <main className="w-full min-w-0 overflow-x-clip px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 lg:pb-8">
          <div className="mx-auto w-full max-w-7xl min-w-0">
            {children}
          </div>
        </main>
      </div>

      <AdminBottomNav t={t} onOpenMore={() => setMobileOpen(true)} />
    </div>
  );
}