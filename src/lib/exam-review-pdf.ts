import fs from "node:fs";
import path from "node:path";
import type { AttemptReviewPayload } from "./exam-review";
import { buildAttemptReviewHtml } from "./exam-review";

let cachedFontsCss: string | null = null;

function getEmbeddedFontsCss(): string {
  if (cachedFontsCss) return cachedFontsCss;

  const digitsPath = path.join(process.cwd(), "public", "fonts", "siraj-digits.ttf");
  const regularPath = path.join(process.cwd(), "public", "fonts", "NotoNaskhArabic-Regular.ttf");
  const boldPath = path.join(process.cwd(), "src", "lib", "certificates", "fonts", "NotoNaskhArabic-Bold.ttf");

  const rules: string[] = [];

  if (fs.existsSync(digitsPath)) {
    const b64 = fs.readFileSync(digitsPath).toString("base64");
    rules.push(`
      @font-face {
        font-family: "sirajDigits";
        src: url("data:font/ttf;base64,${b64}") format("truetype");
        font-weight: 400 700;
        font-style: normal;
        unicode-range: U+0025, U+0030-0039, U+0660-0669, U+066A, U+06F0-06F9;
      }
    `);
  }

  if (fs.existsSync(regularPath)) {
    const b64 = fs.readFileSync(regularPath).toString("base64");
    rules.push(`
      @font-face {
        font-family: "SirajNotoNaskh";
        src: url("data:font/ttf;base64,${b64}") format("truetype");
        font-weight: 400;
        font-style: normal;
      }
    `);
  }

  if (fs.existsSync(boldPath)) {
    const b64 = fs.readFileSync(boldPath).toString("base64");
    rules.push(`
      @font-face {
        font-family: "SirajNotoNaskh";
        src: url("data:font/ttf;base64,${b64}") format("truetype");
        font-weight: 700;
        font-style: normal;
      }
    `);
  }

  cachedFontsCss = rules.join("\n");
  return cachedFontsCss;
}

function findLocalBrowserExecutable(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function renderAttemptReviewPdf(
  data: AttemptReviewPayload,
  studentName?: string | null
): Promise<Buffer> {
  const puppeteer = (await import("puppeteer-core")).default;
  const localExecutable = findLocalBrowserExecutable();

  let executablePath: string;
  let args: string[];

  if (localExecutable) {
    executablePath = localExecutable;
    args = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--font-render-hinting=none",
    ];
  } else {
    const chromium = (await import("@sparticuz/chromium")).default;
    executablePath = await chromium.executablePath();
    args = chromium.args;
  }

  const html = buildAttemptReviewHtml(data, getEmbeddedFontsCss(), studentName);
  const browser = await puppeteer.launch({
    executablePath,
    args,
    headless: true,
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const pdfBytes = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      margin: {
        top: "0px",
        right: "0px",
        bottom: "0px",
        left: "0px",
      },
    });
    return Buffer.from(pdfBytes);
  } finally {
    await browser.close();
  }
}