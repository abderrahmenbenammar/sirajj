"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Award,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  GraduationCap,
  ClipboardCheck,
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

  // Same protection as before: ADMIN sees everything, anyone else is sent away.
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

  if (status === "loading") {
    return (
      <div className="min-h-screen flex min-w-0 items-center justify-center bg-gray-50 dark:bg-gray-950">
        <SirajLoading />
      </div>
    );
  }
  if (session?.user?.role !== "ADMIN") return null;

  const adminName = session.user.name ?? session.user.email ?? "";
  const adminInitial = (adminName.trim().charAt(0) || "م").toUpperCase();

  const sidebarBody = (
    <div className="flex flex-col min-w-0 h-full">
      <div className={`flex items-center gap-2.5 px-4 pt-5 pb-4 ${collapsed ? "lg:justify-center lg:px-2" : ""}`}>
        <Link href="/admin" className="flex items-center gap-2.5 min-w-0" aria-label={t("لوحة الإدارة", "Admin")}>
          <span className="shrink-0 w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-lg font-bold">
            س
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-sm font-bold text-gray-900 dark:text-white leading-tight">{t("سراج", "Siraj")}</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400 leading-tight">{t("لوحة الإدارة", "Admin panel")}</span>
            </span>
          )}
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-4" aria-label={t("تنقل الإدارة", "Admin navigation")}>
        {NAV.map((block, bi) => (
          <div key={bi}>
            {block.labelAr && !collapsed && (
              <p className="px-3 mb-1.5 text-sm font-semibold text-gray-400 dark:text-gray-500">{t(block.labelAr, block.labelEn ?? "")}</p>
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
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                        collapsed ? "lg:justify-center" : ""
                      } ${
                        active
                          ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                          : "text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                      }`}
                    >
                      <Icon size={18} className="shrink-0" />
                      {!collapsed && <span className="truncate">{t(item.ar, item.en)}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-gray-200 dark:border-gray-800">
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden lg:flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors duration-150"
          aria-label={t("طي القائمة", "Collapse menu")}
        >
          {collapsed ? <ChevronsRight size={16} className="rtl:rotate-180" /> : <ChevronsLeft size={16} className="rtl:rotate-180" />}
          {!collapsed && <span>{t("تصغير", "Collapse")}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div dir={t("rtl", "ltr")} className="min-h-dvh w-full max-w-full overflow-x-clip bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 z-30 bg-white dark:bg-gray-900 border-e border-gray-200 dark:border-gray-800 transition-[width] duration-200 overflow-x-clip ${
          collapsed ? "lg:w-20" : "lg:w-64"
        }`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto">
          {sidebarBody}
        </div>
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
          <aside className="relative z-10 flex flex-col h-full w-[min(19rem,86vw)] max-w-[86vw] bg-white dark:bg-gray-900 border-e border-gray-200 dark:border-gray-800 shadow-2xl overflow-x-clip">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-800 shrink-0">
              <span className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
                {t("قائمة الإدارة", "Admin Menu")}
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label={t("إغلاق القائمة", "Close menu")}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto pb-6">
              {sidebarBody}
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div
        className={`min-w-0 w-full max-w-full overflow-x-clip transition-[margin] duration-200 ${
          collapsed ? "lg:ms-20" : "lg:ms-64"
        }`}
      >
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-gray-950/90 backdrop-blur border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-center justify-between gap-2 sm:gap-3 h-full px-3 sm:px-6 lg:px-8 min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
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

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline-block text-sm font-medium text-gray-700 dark:text-gray-300 max-w-44 truncate">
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

        <main className="min-w-0 w-full max-w-full overflow-x-clip px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <div className="mx-auto w-full max-w-7xl min-w-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
