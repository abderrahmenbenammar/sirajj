"use client";

import Link from "next/link";
import Image from "next/image";
import { useLang } from "@/lib/lang-context";
import AndroidDownloadLink from "@/components/AndroidDownloadLink";

export default function Footer() {
  const { t } = useLang();

  return (
    <footer className="theme-dark-surface bg-gray-950 text-gray-300">
      {/* Footer Links */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Brand */}
          <div>
            <Link href="/" className="inline-flex items-center gap-1 sm:gap-1.5 mb-4" aria-label={t("سراج", "SIRAJ")}>
              <Image
                src="/siraj-logo.png"
                alt={t("سراج", "SIRAJ")}
                width={1254}
                height={1254}
                className="h-7 sm:h-9 w-auto object-contain shrink-0"
              />
              <Image
                src="/siraj-wordmark.png"
                alt=""
                width={2048}
                height={2048}
                className="h-9 sm:h-12 aspect-[1284/742] w-auto object-cover object-center shrink-0"
              />
              <Image
                src="/siraj-logo.png"
                alt=""
                width={1254}
                height={1254}
                className="h-7 sm:h-9 w-auto object-contain shrink-0"
              />
            </Link>
            <p className="text-sm text-gray-400 leading-relaxed mb-4">
              {t(
                "أكاديمية تعليمية إسلامية حديثة تجعل العلم الشرعي في متناول الجميع.",
                "A modern Islamic educational academy making religious knowledge accessible to all."
              )}
            </p>
            <AndroidDownloadLink variant="footer" />

          </div>

          {/* Quick Links */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-4 uppercase tracking-wider">{t("روابط سريعة", "Quick Links")}</h4>
            <ul className="space-y-2.5">
              {[
                { href: "/courses", label: t("الدورات", "Courses") },
                { href: "/library", label: t("المكتبة", "Library") },
                { href: "/about", label: t("عن سراج", "About") },
                { href: "/contact", label: t("اتصل بنا", "Contact") },
                { href: "/faq", label: t("الأسئلة الشائعة", "FAQ") },
              ].map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-emerald-400 transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Library */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-4 uppercase tracking-wider">{t("المكتبة", "Library")}</h4>
            <ul className="space-y-2.5">
              {[
                { href: "/library?type=books", label: t("الكتب", "Books") },
                { href: "/library?type=articles", label: t("المقالات", "Articles") },
                { href: "/library?type=research", label: t("الأبحاث", "Research") },
                { href: "/library?type=lectures", label: t("المحاضرات", "Lectures") },
              ].map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-emerald-400 transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-4 uppercase tracking-wider">{t("قانوني", "Legal")}</h4>
            <ul className="space-y-2.5">
              {[
                { href: "/terms", label: t("الشروط والأحكام", "Terms of Service") },
                { href: "/privacy", label: t("سياسة الخصوصية", "Privacy Policy") },
              ].map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-emerald-400 transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Bottom */}
      <div className="border-t border-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-base text-gray-500">
              © {new Date().getFullYear()} {t("سراج | أكاديمية التعليم الإسلامي", "SIRAJ | Islamic Learning Academy")}. {t("جميع الحقوق محفوظة.", "All rights reserved.")}
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
