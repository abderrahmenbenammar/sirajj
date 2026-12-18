import { GlobalFonts, createCanvas, loadImage } from "@napi-rs/canvas";
import QRCode from "qrcode";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import {
  CERT_WIDTH,
  CERT_HEIGHT,
  CERT_ZONES,
  CERT_META_CLEAR,
  CERT_META_BG,
  CERT_META_BORDER,
  gradeFor,
  formatScore,
  formatDurationDetailed,
  formatDateAr,
  verifyUrlFor,
  type CertTextZone,
  COLOR_STUDENT_NAME,
  COLOR_COURSE_NAME,
  COLOR_GRADE,
  COLOR_EVALUATION,
  COLOR_DATE,
  COLOR_DURATION,
  COLOR_CERT_NUMBER,
  COLOR_QR_FOREGROUND,
  COLOR_QR_BACKGROUND,
} from "./layout";
import { toWesternDigits } from "../format";
import { computeFinalScore } from "./score";

// Deterministic certificate image generation on the immutable template.
// Text runs through Skia (real Arabic shaping + Unicode bidi), proven
// against an independent reference shaper: multi-word names, mixed
// digit strings, hamza/ya/marbuta forms and the QR payload all match,
// with order verified (mirrored output rejected). No manual string
// reversal anywhere: direction is declared per value (rtl/ltr) and the
// engine orders runs itself.

const FONT_REGULAR = "SirajNaskh";
const FONT_BOLD = "SirajNaskhBold";
const TEMPLATE_REL = path.join("src", "lib", "certificates", "template-art-2464x1728.jpg");
const REGULAR_REL = path.join("src", "lib", "certificates", "fonts", "NotoNaskhArabic-Regular.ttf");
const BOLD_REL = path.join("src", "lib", "certificates", "fonts", "NotoNaskhArabic-Bold.ttf");

let fontsRegistered = false;
function ensureFonts() {
  if (fontsRegistered) return;
  const root = process.cwd();
  GlobalFonts.registerFromPath(path.join(root, REGULAR_REL), FONT_REGULAR);
  GlobalFonts.registerFromPath(path.join(root, BOLD_REL), FONT_BOLD);
  fontsRegistered = true;
}

let templateImage: Awaited<ReturnType<typeof loadImage>> | null = null;
async function loadTemplate() {
  if (!templateImage) {
    templateImage = await loadImage(path.join(process.cwd(), TEMPLATE_REL));
  }
  return templateImage;
}

function fontFor(weight: 400 | 500 | 700): string {
  return weight === 700 ? FONT_BOLD : FONT_REGULAR;
}

// Invisible Unicode bidi controls (RLM/LRM marks that Node's ar-locale
// date formatter emits, isolates, BOM). Paragraph direction is already
// declared explicitly per value below, so these hints carry no visible
// information — but Skia positions runs differently when they are present
// (verified: identical output with/without them must hold). Stripping them
// keeps rendering byte-stable. ZWJ/ZWNJ are linguistically significant and
// are intentionally preserved.
function stripBidiControls(text: string): string {
  // U+200E, U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF (escapes kept
  // explicit so no invisible literal ever hides in this pattern).
  return text.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
}

// Largest size that fits the zone, measured with the real shaper
// (linear scaling: one measurement is exact, then clamp to the minimum).
function fitFontSize(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  text: string,
  zone: { w: number; h: number; fontSize: number; minFontSize: number; weight: 400 | 500 | 700 }
): number {
  const weight = zone.weight === 700 ? 700 : 400;
  ctx.font = `${weight} ${zone.fontSize}px "${fontFor(zone.weight)}"`;
  const m = ctx.measureText(text);
  const w = m.width || 1;
  const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent || zone.fontSize;
  const ratio = Math.min(zone.w / w, zone.h / h, 1);
  return Math.max(zone.minFontSize, Math.floor(zone.fontSize * ratio));
}

function drawStaticText(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  text: string,
  options: {
    x: number;
    y: number;
    w: number;
    h: number;
    fontSize: number;
    minFontSize: number;
    weight: 400 | 500 | 700;
    color: string | CanvasGradient;
    align?: "center" | "right";
  },
) {
  const zone = { ...options, weight: options.weight };
  const size = fitFontSize(ctx, text, zone);
  ctx.font = `${options.weight === 700 ? 700 : 400} ${size}px "${fontFor(options.weight)}"`;
  ctx.direction = "rtl";
  ctx.textAlign = options.align ?? "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = options.color;
  const x = options.align === "right" ? options.x + options.w : options.x + options.w / 2;
  const y = options.y + options.h / 2;
  if (options.weight === 500) {
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = options.color;
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
}

export interface CertificateRenderData {
  studentName: string;
  courseTitle: string;
  scoreText: string;
  gradeText: string;
  dateText: string;
  durationText: string;
  code: string;
  verifyUrl: string;
}

export async function getCertificateRenderData(certificateId: string): Promise<CertificateRenderData | null> {
  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
    include: {
      course: { select: { id: true, titleAr: true, durationSeconds: true } },
      student: { select: { fullName: true } },
    },
  });
  if (!certificate) return null;
  // Stored snapshots win (history never shifts under edits); the course's
  // manual duration is the fallback for rows issued before it existed.
  // Video lengths are never consulted here.
  const [progress, final] = await Promise.all([
    prisma.studentCourseProgress.findUnique({
      where: { studentId_courseId: { studentId: certificate.studentId, courseId: certificate.courseId } },
      select: { completedAt: true },
    }),
    computeFinalScore(certificate.studentId, certificate.courseId),
  ]);
  // Stored snapshots win (history never shifts under edits); the live
  // computation is only a fallback for rows issued before it existed.
  const stored = certificate.finalScorePercentage === null ? null : Number(certificate.finalScorePercentage);
  const bestScore = stored ?? final.percentage ?? 0;
  const totalSeconds = certificate.durationSeconds ?? certificate.course.durationSeconds ?? null;
  return {
    studentName: certificate.student.fullName,
    courseTitle: certificate.course.titleAr,
    scoreText: formatScore(bestScore),
    gradeText: gradeFor(bestScore),
    dateText: formatDateAr(progress?.completedAt ?? certificate.issueDate),
    durationText: formatDurationDetailed(totalSeconds),
    code: certificate.certificateCode,
    verifyUrl: verifyUrlFor(certificate.certificateCode),
  };
}

interface PlacedText {
  zone: CertTextZone;
  text: string;
  direction: "rtl" | "ltr";
  color: string;
}

export async function renderCertificateImage(data: CertificateRenderData): Promise<Buffer> {
  ensureFonts();
  const [template, qrDataUrl] = await Promise.all([
    loadTemplate(),
    QRCode.toDataURL(data.verifyUrl, {
      width: 456,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: COLOR_QR_FOREGROUND, light: COLOR_QR_BACKGROUND },
    }),
  ]);
  const qrImage = await loadImage(Buffer.from(qrDataUrl.split(",")[1], "base64"));

  const canvas = createCanvas(CERT_WIDTH, CERT_HEIGHT);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(template, 0, 0, CERT_WIDTH, CERT_HEIGHT);

  ctx.save();
  ctx.fillStyle = CERT_META_BG;
  ctx.fillRect(CERT_META_CLEAR.x, CERT_META_CLEAR.y, CERT_META_CLEAR.w, CERT_META_CLEAR.h);
  ctx.strokeStyle = CERT_META_BORDER;
  ctx.lineWidth = 2;
  for (const zone of CERT_ZONES.values) {
    const r = zone.h / 2;
    ctx.beginPath();
    ctx.moveTo(zone.x + r, zone.y);
    ctx.lineTo(zone.x + zone.w - r, zone.y);
    ctx.arc(zone.x + zone.w - r, zone.y + r, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(zone.x + r, zone.y + zone.h);
    ctx.arc(zone.x + r, zone.y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  drawStaticText(ctx, "منصة سراج التعليمية", {
    x: 840, y: 303, w: 784, h: 96, fontSize: 70, minFontSize: 60,
    weight: 500, color: "#080808",
  });

  const titleGradient = ctx.createLinearGradient(650, 0, 1810, 0);
  titleGradient.addColorStop(0, "#073b3b");
  titleGradient.addColorStop(0.55, "#087466");
  titleGradient.addColorStop(1, "#08ad61");
  drawStaticText(ctx, "شهادة إتمام دورة", {
    x: 600, y: 437, w: 1264, h: 190, fontSize: 190, minFontSize: 128,
    weight: 700, color: titleGradient,
  });

  drawStaticText(ctx, "تشهد منصة سراج بأن", {
    x: 770, y: 625, w: 924, h: 150, fontSize: 72, minFontSize: 58,
    weight: 500, color: "#080808",
  });
  drawStaticText(ctx, "قد أتم بنجاح دورة", {
    x: 840, y: 915, w: 784, h: 150, fontSize: 80, minFontSize: 64,
    weight: 500, color: "#080808",
  });
  drawStaticText(ctx, "وأتم متطلبات الدورة واجتاز التقييم بنجاح.", {
    x: 650, y: 1157, w: 1164, h: 150, fontSize: 72, minFontSize: 58,
    weight: 500, color: "#080808",
  });

  const labels = ["الدرجة:", "التقييم:", "تاريخ الإتمام:", "مدة الدورة:"];
  const metaValues = [data.scoreText, data.gradeText, data.dateText, data.durationText];
  const metaColors = [COLOR_GRADE, COLOR_EVALUATION, COLOR_DATE, COLOR_DURATION];
  for (const [index, label] of labels.entries()) {
    const zone = CERT_ZONES.values[index];
    const innerPad = 30;
    const valueGap = 20;
    const labelSize = fitFontSize(ctx, label, { w: 230, h: zone.h - 14, fontSize: 40, minFontSize: 32, weight: 500 });
    ctx.font = `400 ${labelSize}px "${fontFor(500)}"`;
    const labelW = Math.ceil(ctx.measureText(label).width || 1);
    const labelRight = zone.x + zone.w - innerPad;
    drawStaticText(ctx, label, {
      x: labelRight - labelW, y: zone.y, w: labelW, h: zone.h, fontSize: labelSize, minFontSize: labelSize,
      weight: 500, color: "#080808", align: "right",
    });
    const valLeft = zone.x + innerPad;
    const valWidth = Math.max(80, labelRight - labelW - valueGap - valLeft);
    const valText = toWesternDigits(stripBidiControls(metaValues[index]));
    const valSize = fitFontSize(ctx, metaValues[index], { w: valWidth, h: zone.h - 16, fontSize: 40, minFontSize: 20, weight: 400 });
    ctx.font = `400 ${valSize}px "${fontFor(400)}"`;
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = metaColors[index];
    ctx.fillText(valText, valLeft + valWidth, zone.y + zone.h / 2);
  }

  drawStaticText(ctx, "رمز التحقق", {
    x: 278, y: 1490, w: 280, h: 60, fontSize: 36, minFontSize: 30,
    weight: 700, color: "#000000",
  });
  drawStaticText(ctx, "لا تعد هذه الشهادة تزكية ولا شهادة علمية", {
    x: 1820, y: 1588, w: 550, h: 46, fontSize: 30, minFontSize: 24,
    weight: 400, color: "#1f1f1f",
  });

  const placed: PlacedText[] = [
    { zone: CERT_ZONES.studentName, text: data.studentName, direction: "rtl", color: COLOR_STUDENT_NAME },
    { zone: CERT_ZONES.courseName, text: data.courseTitle, direction: "rtl", color: COLOR_COURSE_NAME },
    { zone: CERT_ZONES.certNumber, text: data.code, direction: "ltr", color: COLOR_CERT_NUMBER },
  ];

  ctx.textBaseline = "middle";
  for (const item of placed) {
    const text = toWesternDigits(stripBidiControls(item.text));
    const size = fitFontSize(ctx, item.text, item.zone);
    ctx.font = `${item.zone.weight} ${size}px "${fontFor(item.zone.weight)}"`;
    ctx.direction = item.direction;
    ctx.fillStyle = item.color;
    if (item.zone.align === "center") {
      ctx.textAlign = "center";
      ctx.fillText(text, item.zone.x + item.zone.w / 2, item.zone.y + item.zone.h / 2);
    } else {
      ctx.textAlign = "right";
      ctx.fillText(text, item.zone.x + item.zone.w, item.zone.y + item.zone.h / 2);
    }
  }

  ctx.direction = "ltr";
  ctx.drawImage(qrImage, CERT_ZONES.qr.x, CERT_ZONES.qr.y, CERT_ZONES.qr.size, CERT_ZONES.qr.size);
  return Buffer.from(canvas.encodeSync("png"));
}

export async function renderCertificateById(certificateId: string): Promise<Buffer | null> {
  const data = await getCertificateRenderData(certificateId);
  if (!data) return null;
  return renderCertificateImage(data);
}
