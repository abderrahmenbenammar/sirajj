"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/lang-context";
import { useTheme } from "@/lib/theme-context";
import { useAuth } from "@/lib/auth-context";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { Menu, X, Search, Sun, Moon, User, LogOut, ShieldCheck, Brain, Download, Compass } from "lucide-react";
import SirajTooltip from "@/components/ui/SirajTooltip";
import NotificationBell from "@/components/layout/NotificationBell";

const APK_URL = "/downloads/siraj.apk";
const APK_DOWNLOADED_KEY = "siraj_apk_downloaded";
const emptySubscribe = () => () => {};
const getIsWebSnapshot = () => {
  try {
    return !Capacitor.isNativePlatform();
  } catch {
    return true;
  }
};
const getServerSnapshot = () => false;

export default function Navbar() {
  const { lang, toggleLang, t } = useLang();
  const { theme, toggleTheme } = useTheme();
  const { isAuthenticated, user, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobileBackdropRef = useRef<HTMLDivElement>(null);
  const showAppLinks = useSyncExternalStore(emptySubscribe, getIsWebSnapshot, getServerSnapshot);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setUserMenuOpen(false);
      setMobileOpen(false);
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [pathname]);

  useEffect(() => {
    const closeAll = () => {
      setUserMenuOpen(false);
      setMobileOpen(false);
    };
    window.addEventListener("siraj:open-search", closeAll);
    return () => window.removeEventListener("siraj:open-search", closeAll);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (userMenuRef.current && target && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (mobileBackdropRef.current?.contains(target)) return;
      if (mobileMenuRef.current?.contains(target)) return;
      if (mobileToggleRef.current?.contains(target)) return;
      setMobileOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen]);
  const [apiCourses, setApiCourses] = useState<{ id: string; title: string; titleEn: string }[]>([]);
  const [apiLibrary, setApiLibrary] = useState<{ id: string; titleAr: string; titleEn: string; type: string }[]>([]);

  // Real data for search suggestions (PostgreSQL via public APIs).
  useEffect(() => {
    if (!searchOpen) return;
    if (apiCourses.length === 0) {
      fetch("/api/courses")
        .then((response) => (response.ok ? response.json() : []))
        .then((data: unknown) => {
          if (Array.isArray(data)) setApiCourses(data as { id: string; title: string; titleEn: string }[]);
        })
        .catch(() => undefined);
    }
    fetch("/api/library?take=5")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const items =
          typeof data === "object" && data !== null && Array.isArray((data as { items?: unknown }).items)
            ? ((data as { items: unknown }).items as { id: string; titleAr: string; titleEn: string; type: string }[])
            : [];
        setApiLibrary(items);
      })
      .catch(() => undefined);
  }, [searchOpen, apiCourses.length]);

  const navLinks: { href: string; label: string; matchPrefix?: boolean }[] = [
    { href: "/", label: t("الرئيسية", "Home") },
    { href: "/courses", label: t("الدورات", "Courses") },
    { href: "/paths", label: t("المسارات", "Paths") },
    { href: "/library", label: t("المكتبة", "Library") },
    { href: "/dashboard/mutoon", label: t("الحفظ والتسميع", "Memorization"), matchPrefix: true },
    { href: "/attendance", label: t("المجالس", "Attendance"), matchPrefix: true },
    { href: "/about", label: t("عن سراج", "About") },
    { href: "/contact", label: t("اتصل بنا", "Contact") },
  ];

  const courseResults = searchQuery.length > 1 ? apiCourses
    .filter((c) => c.title.toLowerCase().includes(searchQuery.toLowerCase()) || c.titleEn.toLowerCase().includes(searchQuery.toLowerCase()))
    .slice(0, 5)
    .map((c) => ({ type: t("دورة", "Course"), title: t(c.title, c.titleEn), href: `/courses/${c.id}` })) : [];

  const libraryResults = searchQuery.length > 1 ? apiLibrary
    .filter((item) => item.titleAr.toLowerCase().includes(searchQuery.toLowerCase()) || item.titleEn.toLowerCase().includes(searchQuery.toLowerCase()))
    .slice(0, 5)
    .map((item) => ({ type: t("مكتبة", "Library"), title: t(item.titleAr, item.titleEn), href: `/library/${item.id}` })) : [];

  const searchResults = [...courseResults, ...libraryResults].filter(r => r.title.toLowerCase().includes(searchQuery.toLowerCase()));
  const avatarSrc = user?.image?.trim() ?? "";
  const showAvatar = Boolean(avatarSrc) && failedAvatarUrl !== avatarSrc;

  return (
    <>
      {mobileOpen && (
        <div
          ref={mobileBackdropRef}
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] cursor-pointer xl:hidden"
        />
      )}
      <nav className="safe-top fixed top-0 inset-x-0 z-50 bg-white/80 dark:bg-gray-950/80 backdrop-blur-xl border-b border-gray-300/70 dark:border-gray-800/50 overflow-x-clip max-w-full">
        <div className="w-full max-w-[1536px] mx-auto px-[16px] lg:px-[24px]">
          <div className="flex items-center justify-between gap-[12px] h-[64px] lg:h-[72px] min-w-0">
            {/* Logo */}
            <Link href="/" className="flex items-center shrink-0" aria-label={t("سراج", "SIRAJ")}>
              <Image
                src="/shiar.png"
                alt={t("سراج", "SIRAJ")}
                width={1200}
                height={560}
                className="h-[36px] sm:h-[40px] lg:h-[44px] w-auto object-contain shrink-0"
              />
            </Link>

            {/* Desktop Nav — explicit px sizes keep the 8 links compact and
                prevent the 24px public root font-size from pushing left controls out */}
            <div className="hidden xl:flex items-center gap-[4px] min-[1400px]:gap-[6px] min-w-0 whitespace-nowrap">
              {navLinks.map((link) => {
                const isActive = link.matchPrefix ? pathname.startsWith(link.href) : pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`inline-flex items-center px-[10px] min-[1400px]:px-[12px] py-[7px] rounded-[8px] text-[16px] min-[1400px]:text-[18px] font-semibold leading-normal whitespace-nowrap transition-all duration-200 ${
                      isActive
                        ? "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70"
                        : "text-gray-800 dark:text-gray-100 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-gray-100 dark:hover:bg-gray-800/70"
                    }`}
                  >
                    {link.label}
                    {link.href === "/attendance" && (
                      <span className="ms-[6px] inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/15 px-[8px] py-[3px] text-[12px] font-bold leading-none text-emerald-700 dark:text-emerald-300">
                        {t("خاص", "Special")}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Left Actions — utility controls stay compact with explicit px sizes */}
            <div className="flex items-center gap-[4px] shrink-0">
              {/* Search */}
              <SirajTooltip label={t("البحث في الدورات والمكتبة", "Search courses and library")} side="bottom">
                <button
                  onClick={() => window.dispatchEvent(new Event("siraj:open-search"))}
                  className="p-[6px] rounded-[8px] text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  aria-label={t("بحث", "Search")}
                >
                  <Search size={18} />
                </button>
              </SirajTooltip>

              {/* Language */}
              <SirajTooltip label={t("تبديل لغة الواجهة", "Switch interface language")} side="bottom">
                <button
                  onClick={toggleLang}
                  className="px-[8px] py-[4px] rounded-[8px] text-[13px] font-medium leading-normal text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors border border-gray-200 dark:border-gray-700"
                >
                  {lang === "ar" ? "EN" : "عر"}
                </button>
              </SirajTooltip>

              {/* Theme */}
              <SirajTooltip label={t("التبديل بين الوضع الفاتح والداكن", "Switch between light and dark mode")} side="bottom">
                <button
                  onClick={toggleTheme}
                  className="p-[6px] rounded-[8px] text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  aria-label={t("تغيير السمة", "Toggle theme")}
                >
                  {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
                </button>
              </SirajTooltip>

              {/* Notifications */}
              {isAuthenticated && (
                <SirajTooltip label={t("الإشعارات", "Notifications")} side="bottom">
                  <NotificationBell />
                </SirajTooltip>
              )}

              {/* Auth */}
              {isAuthenticated ? (
                <div className="relative" ref={userMenuRef}>
                  <SirajTooltip label={t("قائمة الحساب", "Account menu")} side="bottom">
                    <button
                      type="button"
                      aria-expanded={userMenuOpen}
                      aria-haspopup="menu"
                      onClick={() => setUserMenuOpen((prev) => !prev)}
                      className="flex items-center gap-[6px] px-[6px] py-[4px] rounded-[8px] hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    >
                      <div className="w-[32px] h-[32px] rounded-full bg-emerald-100 dark:bg-emerald-900 flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-emerald-500/20">
                        {showAvatar ? (
                          <img
                            src={avatarSrc}
                            alt={user?.name || t("صورة الحساب", "Account avatar")}
                            referrerPolicy="no-referrer"
                            onError={() => setFailedAvatarUrl(avatarSrc)}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User size={15} className="text-emerald-700 dark:text-emerald-400" />
                        )}
                      </div>
                      <span className="hidden sm:block xl:hidden 2xl:block max-w-[140px] truncate text-[14px] font-medium leading-normal whitespace-nowrap text-gray-700 dark:text-gray-300">
                        {user?.name?.split(" ").slice(0, 2).join(" ")}
                      </span>
                    </button>
                  </SirajTooltip>
                  {userMenuOpen && (
                    <div className="absolute top-full mt-[8px] end-0 w-[224px] bg-white dark:bg-gray-900 rounded-[12px] shadow-xl border border-gray-200 dark:border-gray-800 py-[8px] z-50">
                      {user?.role === "ADMIN" && (
                        <Link href="/admin" className="flex items-center gap-[10px] px-[14px] py-[9px] text-[15px] leading-normal text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30" onClick={() => setUserMenuOpen(false)}>
                          <ShieldCheck size={15} className="shrink-0" />
                          {t("لوحة الإدارة", "Admin Panel")}
                        </Link>
                      )}
                      <Link href="/dashboard" className="flex items-center gap-[10px] px-[14px] py-[9px] text-[15px] leading-normal text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800" onClick={() => setUserMenuOpen(false)}>
                        <User size={15} className="shrink-0" />
                        {t("لوحة التحكم", "Dashboard")}
                      </Link>
                      <Link href="/dashboard/mutoon" className="flex items-center gap-[10px] px-[14px] py-[9px] text-[15px] leading-normal text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800" onClick={() => setUserMenuOpen(false)}>
                        <Brain size={15} className="shrink-0" />
                        {t("الحفظ والتسميع", "Memorization")}
                      </Link>
                      <Link href="/dashboard/profile" className="flex items-center gap-[10px] px-[14px] py-[9px] text-[15px] leading-normal text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800" onClick={() => setUserMenuOpen(false)}>
                        <User size={15} className="shrink-0" />
                        {t("الملف الشخصي", "Profile")}
                      </Link>
                      <Link href="/dashboard/settings" className="flex items-center gap-[10px] px-[14px] py-[9px] text-[15px] leading-normal text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800" onClick={() => setUserMenuOpen(false)}>
                        <User size={15} className="shrink-0" />
                        {t("الإعدادات", "Settings")}
                      </Link>
                      <hr className="my-[6px] border-gray-200 dark:border-gray-700" />
                      <button
                        onClick={() => { logout(); setUserMenuOpen(false); }}
                        className="flex items-center gap-[10px] w-full px-[14px] py-[9px] text-[15px] leading-normal text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <LogOut size={15} className="shrink-0" />
                        {t("تسجيل الخروج", "Logout")}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <Link
                  href="/auth/login"
                  className="hidden sm:flex items-center gap-[8px] px-[14px] py-[6px] bg-emerald-700 hover:bg-emerald-800 text-white text-[14px] font-medium leading-normal whitespace-nowrap rounded-[8px] transition-colors shadow-lg shadow-emerald-500/20"
                >
                  {t("ابدأ رحلة التعلم", "Start Learning")}
                </Link>
              )}

              {/* Mobile menu button */}
              <SirajTooltip label={t("فتح/إغلاق القائمة", "Open or close the menu")} side="bottom">
                <button
                  ref={mobileToggleRef}
                  type="button"
                  aria-expanded={mobileOpen}
                  onClick={() => setMobileOpen((prev) => !prev)}
                  className="xl:hidden p-[8px] rounded-[8px] text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  aria-label={t("القائمة", "Menu")}
                >
                  {mobileOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
              </SirajTooltip>
            </div>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileOpen && (
          <div
            ref={mobileMenuRef}
            className="xl:hidden border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 max-h-[calc(100dvh_-_4rem_-_env(safe-area-inset-top))] lg:max-h-[calc(100dvh_-_4.5rem_-_env(safe-area-inset-top))] overflow-y-auto overscroll-contain"
          >
            <div className="px-[16px] py-[12px] space-y-[4px]">
              {navLinks.map((link) => {
                const isActive = link.matchPrefix ? pathname.startsWith(link.href) : pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center px-[16px] py-[10px] rounded-[8px] text-[15px] font-medium leading-normal whitespace-nowrap transition-colors ${
                      isActive
                        ? "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50"
                        : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
                    }`}
                  >
                    {link.label}
                    {link.href === "/attendance" && (
                      <span className="ms-[6px] inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-[8px] py-[2px] text-[11px] font-semibold leading-none text-emerald-700 dark:text-emerald-300">
                        {t("خاص", "Special")}
                      </span>
                    )}
                  </Link>
                );
              })}
              {!isAuthenticated && (
                <Link
                  href="/auth/login"
                  onClick={() => setMobileOpen(false)}
                  className="block px-[16px] py-[10px] rounded-[8px] text-[15px] font-medium leading-normal whitespace-nowrap text-center bg-emerald-700 text-white mt-[8px]"
                >
                  {t("ابدأ رحلة التعلم", "Start Learning")}
                </Link>
              )}
              {showAppLinks && (
                <div className="mt-[8px] pt-[8px] border-t border-gray-200 dark:border-gray-800 space-y-[6px]">
                  <p className="px-[16px] text-[12px] font-semibold text-gray-500 dark:text-gray-400">
                    {t("تطبيق سراج", "SIRAJ App")}
                  </p>
                  <a
                    href={APK_URL}
                    download="siraj.apk"
                    onClick={() => {
                      try {
                        window.localStorage.setItem(APK_DOWNLOADED_KEY, "true");
                      } catch {}
                      setMobileOpen(false);
                    }}
                    className="flex items-center justify-between gap-[8px] px-[16px] py-[10px] rounded-[8px] text-[15px] font-medium leading-normal whitespace-nowrap bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition-colors"
                  >
                    <span className="flex items-center gap-[8px] min-w-0">
                      <Download size={16} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{t("تحميل التطبيق (أندرويد)", "Download App (Android)")}</span>
                    </span>
                    <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-[8px] py-[2px] text-[11px] font-semibold leading-none text-emerald-700 dark:text-emerald-300">
                      APK
                    </span>
                  </a>
                  <Link
                    href="/install-ios"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-[8px] px-[16px] py-[10px] rounded-[8px] text-[15px] font-medium leading-normal whitespace-nowrap text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 border border-gray-200 dark:border-gray-700/70 transition-colors"
                  >
                    <Compass size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="truncate">{t("طريقة التثبيت على iPhone", "How to install on iPhone")}</span>
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* Search Overlay */}
      {searchOpen && (
        <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm" onClick={() => { setSearchOpen(false); setSearchQuery(""); }}>
          <div className="max-w-lg mx-auto mt-24 px-4" onClick={(e) => e.stopPropagation()}>
            <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100 dark:border-gray-800">
                <Search size={18} className="text-gray-400 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("ابحث عن دورات، كتب، مقالات...", "Search courses, books, articles...")}
                  className="flex-1 bg-transparent text-gray-900 dark:text-white placeholder-gray-400 outline-none text-base"
                />
                <SirajTooltip label={t("إغلاق البحث", "Close search")} side="bottom">
                  <button onClick={() => { setSearchOpen(false); setSearchQuery(""); }} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                    <X size={18} />
                  </button>
                </SirajTooltip>
              </div>
              {searchResults.length > 0 && (
                <div className="max-h-80 overflow-y-auto py-2">
                  {searchResults.map((result, i) => (
                    <Link
                      key={i}
                      href={result.href}
                      onClick={() => { setSearchOpen(false); setSearchQuery(""); }}
                      className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                    >
                      <span className="text-base font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded">
                        {result.type}
                      </span>
                      <span className="text-base text-gray-700 dark:text-gray-300">{result.title}</span>
                    </Link>
                  ))}
                </div>
              )}
              {searchQuery.length > 1 && searchResults.length === 0 && (
                <div className="px-5 py-8 text-center text-base text-gray-500 dark:text-gray-400">
                  {t("لم يتم العثور على نتائج", "No results found")}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}