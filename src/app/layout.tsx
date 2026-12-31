import { IBM_Plex_Sans_Arabic, Cairo } from "next/font/google";

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const cairoHeading = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["600", "700", "800"],
  variable: "--font-heading",
  display: "swap",
});
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Providers from "@/components/layout/Providers";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import PwaInstallPrompt from "@/components/pwa/PwaInstallPrompt";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PushNativeBootstrap from "@/components/PushNativeBootstrap";
import SirajWidgetBridge from "@/components/SirajWidgetBridge";
import SirajAppUpdater from "@/components/SirajAppUpdater";
import "./globals.css";
import SirajIntroSplash from "@/components/layout/SirajIntroSplash";
import SmartSearchModal from "@/components/SmartSearchModal";

const notoNaskhArabic = localFont({
  src: [
    {
      path: "../lib/certificates/fonts/NotoNaskhArabic-Regular.ttf",
      weight: "400",
      style: "normal",
    },
    {
      path: "../lib/certificates/fonts/NotoNaskhArabic-Bold.ttf",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-noto-naskh",
  display: "swap",
});

const maghribiFont = localFont({
  src: "../../public/fonts/Maghribi-Font.ttf",
  weight: "400",
  style: "normal",
  // Deliberately NOT named "--font-maghribi": that name is the Tailwind theme
  // key (--font-maghribi -> the font-maghribi utility in globals.css), and
  // reusing it here would make the custom property self-referencing.
  variable: "--font-maghribi-file",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#059669",
};

export const metadata: Metadata = {
  title: {
    default: "سراج | أكاديمية التعليم الإسلامي",
    template: "%s | سراج",
  },
  description:
    "أكاديمية تعليمية إسلامية حديثة تجعل العلم الشرعي في متناول الجميع. دورات، كتب، أبحاث، ومحاضرات.",
  keywords: ["Islamic learning", "education", "courses", "Quran", "Hadith", "Fiqh", "Aqeedah"],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "سراج",
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning className={`${ibmPlexArabic.variable} ${cairoHeading.variable}`}>
      <head>
        <link rel="preload" as="image" href="/siraj-logo.png" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var isCap=!!(window.androidBridge||(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.bridge)||(window.Capacitor&&(window.Capacitor.isNative===true||(typeof window.Capacitor.isNativePlatform==='function'&&window.Capacitor.isNativePlatform())||(typeof window.Capacitor.getPlatform==='function'&&window.Capacitor.getPlatform()!=='web'))));if(!isCap&&!sessionStorage.getItem('siraj_intro_seen_v1')){var d=document.documentElement;window.__sirajIntroStart=Date.now();d.classList.add('siraj-intro-pending');setTimeout(function(){if(!d.dataset.sirajIntroManaged){d.classList.remove('siraj-intro-pending');}},4500);}}catch(e){}",
          }}
        />
      </head>
      <body className="min-h-screen flex flex-col bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 antialiased font-sans font-sans antialiased">
        {/* Digits-only Noto subset (see globals.css @font-face "sirajDigits").
            Preloaded so it always beats the 116 KB Maghribi face to first
            paint — otherwise ASCII digits could briefly render as Eastern
            Arabic numerals (٠-٩) from Maghribi's outlines. crossorigin
            matches the anonymous-CORS mode of CSS-initiated font fetches. */}
        <link
          rel="preload"
          as="font"
          href="/fonts/siraj-digits.ttf"
          crossOrigin="anonymous"
        />
        <ServiceWorkerRegister />
        <Providers>
          <SirajIntroSplash />
          <PushNativeBootstrap />
          <SirajWidgetBridge />
          <SirajAppUpdater />
          <Navbar />
          <PwaInstallPrompt />
          <main className="flex-1 pt-[calc(4rem_+_env(safe-area-inset-top))] lg:pt-[calc(4.5rem_+_env(safe-area-inset-top))]">{children}</main>
          <Footer />
        </Providers>
        <SmartSearchModal />
      </body>
    </html>
  );
}
