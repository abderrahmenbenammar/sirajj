import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co https://*.supabase.in https://*.googleusercontent.com",
      "font-src 'self'",
      "media-src 'self' https://*.supabase.co https://*.supabase.in https://www.youtube.com",
      "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
      "connect-src 'self' https://*.supabase.co https://*.supabase.in wss://*.supabase.co",
      "worker-src 'self'",
      "manifest-src 'self' https://vercel.com https://*.vercel.app",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ["192.168.1.2"],
  // Native canvas rasterizer for certificate images: must stay external so
  // the bundler does not try to inline its platform binary.
  serverExternalPackages: ["@napi-rs/canvas", "puppeteer-core", "@sparticuz/chromium", "exceljs"],
  // The certificate PDF route reads its blank template and Arabic font from
  // disk at request time (fs), so tracing must ship them with the bundle.
  // Keys are route-path globs (brackets escaped for picomatch); values are
  // resolved from the project root.
  outputFileTracingIncludes: {
    "/api/admin/attendance/sessions/\\[sessionId\\]/pdf": [
      "./public/fonts/NotoNaskhArabic-Regular.ttf",
      "./public/fonts/siraj-digits.ttf",
      "./src/lib/certificates/fonts/NotoNaskhArabic-Bold.ttf",
      "./node_modules/@sparticuz/chromium/bin/**",
    ],
    "/api/exams/attempts/\\[attemptId\\]/pdf": [
      "./public/fonts/NotoNaskhArabic-Regular.ttf",
      "./public/fonts/siraj-digits.ttf",
      "./src/lib/certificates/fonts/NotoNaskhArabic-Bold.ttf",
      "./node_modules/@sparticuz/chromium/bin/**",
    ],
    "/api/exams/attempts/\\[attemptId\\]/email": [
      "./public/fonts/NotoNaskhArabic-Regular.ttf",
      "./public/fonts/siraj-digits.ttf",
      "./src/lib/certificates/fonts/NotoNaskhArabic-Bold.ttf",
      "./node_modules/@sparticuz/chromium/bin/**",
    ],
    "/api/certificates/course/\\[courseId\\]": [
      "./public/templates/**",
      "./public/fonts/NotoNaskhArabic-Regular.ttf",
    ],
  },
  async headers() {
    return [
      {
        source: "/.well-known/assetlinks.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/json; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=3600",
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=86400",
          },
        ],
      },
      {
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "host", value: "syraj.me" }],
        destination: "https://www.syraj.me/",
        permanent: true,
      },
      {
        source: "/:path((?!\\.well-known(?:/|$)).+)",
        has: [{ type: "host", value: "syraj.me" }],
        destination: "https://www.syraj.me/:path",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;