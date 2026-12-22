"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useLang } from "@/lib/lang-context";
import {
  CERT_HEIGHT,
  CERT_WIDTH,
  CERT_ZONES,
  formatScore,
  gradeFor,
} from "@/lib/certificates/layout";

interface PreviewCourseOption {
  id: string;
  titleAr: string;
  titleEn: string;
  durationSeconds: number | null;
}

interface PreviewFormState {
  studentName: string;
  courseTitle: string;
  score: number;
  date: string;
  durationUnknown: boolean;
  hours: number;
  minutes: number;
  code: string;
}

interface CertificatePreviewStudioProps {
  notify: (message: string, kind?: "success" | "error") => void;
}

const ZOOM_STEPS = [50, 75, 100, 125, 150] as const;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeSampleCode(): string {
  const year = new Date().getUTCFullYear();
  let suffix = "";
  for (let i = 0; i < 8; i += 1) {
    suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return `SIRAJ-${year}-${suffix}`;
}

const DEFAULT_STATE: PreviewFormState = {
  studentName: "عبد الرحمن بن عمار",
  courseTitle: "شرح نواقض الإسلام",
  score: 95,
  date: todayIso(),
  durationUnknown: false,
  hours: 6,
  minutes: 25,
  code: "SIRAJ-2026-PREVIEW",
};

const PRESETS: {
  key: string;
  labelAr: string;
  labelEn: string;
  apply: (date: string, code: string) => PreviewFormState;
}[] = [
  {
    key: "standard",
    labelAr: "قياسي",
    labelEn: "Standard",
    apply: (date, code) => ({
      studentName: "عبد الرحمن بن عمار",
      courseTitle: "شرح نواقض الإسلام",
      score: 95,
      date,
      durationUnknown: false,
      hours: 6,
      minutes: 25,
      code,
    }),
  },
  {
    key: "long-name",
    labelAr: "اسم طويل",
    labelEn: "Long name",
    apply: (date, code) => ({
      studentName: "محمد عبد الرحمن بن يوسف بن إبراهيم التلمساني الجزائري",
      courseTitle: "شرح نواقض الإسلام",
      score: 100,
      date,
      durationUnknown: false,
      hours: 14,
      minutes: 50,
      code,
    }),
  },
  {
    key: "long-course",
    labelAr: "عنوان طويل",
    labelEn: "Long title",
    apply: (date, code) => ({
      studentName: "أحمد بن سعيد",
      courseTitle: "الدورة العلمية الشاملة في شرح كتاب الأصول الثلاثة والقواعد الأربع ونواقض الإسلام",
      score: 82.5,
      date,
      durationUnknown: false,
      hours: 32,
      minutes: 15,
      code,
    }),
  },
  {
    key: "edge-min",
    labelAr: "حد أدنى / غير محدد",
    labelEn: "Min / Unset",
    apply: (date, code) => ({
      studentName: "علي",
      courseTitle: "مدخل إلى النحو",
      score: 60,
      date,
      durationUnknown: true,
      hours: 0,
      minutes: 0,
      code,
    }),
  },
];

function buildPreviewQuery(state: PreviewFormState, format: "png" | "pdf", download = false): string {
  const params = new URLSearchParams();
  params.set("format", format);
  params.set("studentName", state.studentName);
  params.set("courseTitle", state.courseTitle);
  params.set("score", String(state.score));
  if (state.date) params.set("date", state.date);
  if (state.durationUnknown) {
    params.set("durationUnknown", "1");
  } else {
    const safeHours = Math.max(0, Math.min(99, Math.floor(state.hours || 0)));
    const safeMinutes = Math.max(0, Math.min(59, Math.floor(state.minutes || 0)));
    params.set("durationSeconds", String(safeHours * 3600 + safeMinutes * 60));
  }
  if (state.code.trim()) params.set("code", state.code.trim());
  if (download) params.set("download", "1");
  return params.toString();
}

export default function CertificatePreviewStudio({ notify }: CertificatePreviewStudioProps) {
  const { t } = useLang();
  const [form, setForm] = useState<PreviewFormState>(DEFAULT_STATE);
  const [activeParams, setActiveParams] = useState<PreviewFormState>(DEFAULT_STATE);
  const [courses, setCourses] = useState<PreviewCourseOption[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [format, setFormat] = useState<"png" | "pdf">("png");
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [showZones, setShowZones] = useState(false);
  const [showWatermark, setShowWatermark] = useState(false);
  const [renderSeq, setRenderSeq] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState(false);
  const [renderMs, setRenderMs] = useState<number | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const liveGrade = useMemo(() => gradeFor(form.score), [form.score]);
  const liveScoreText = useMemo(() => formatScore(form.score), [form.score]);

  const guideBoxes = useMemo(
    () => [
      {
        id: "studentName",
        label: t("اسم الطالب", "Student"),
        box: CERT_ZONES.studentName,
        cls: "border-emerald-400 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100",
        tagCls: "bg-emerald-600/90 text-white",
      },
      {
        id: "courseName",
        label: t("عنوان الدورة", "Course"),
        box: CERT_ZONES.courseName,
        cls: "border-cyan-400 bg-cyan-500/10",
        tagCls: "bg-cyan-600/90 text-white",
      },
      {
        id: "value-0",
        label: t("الدرجة", "Score"),
        box: CERT_ZONES.values[0],
        cls: "border-amber-400 bg-amber-500/10",
        tagCls: "bg-amber-600/90 text-white",
      },
      {
        id: "value-1",
        label: t("التقييم", "Grade"),
        box: CERT_ZONES.values[1],
        cls: "border-amber-400 bg-amber-500/10",
        tagCls: "bg-amber-600/90 text-white",
      },
      {
        id: "value-2",
        label: t("التاريخ", "Date"),
        box: CERT_ZONES.values[2],
        cls: "border-amber-400 bg-amber-500/10",
        tagCls: "bg-amber-600/90 text-white",
      },
      {
        id: "value-3",
        label: t("المدة", "Duration"),
        box: CERT_ZONES.values[3],
        cls: "border-amber-400 bg-amber-500/10",
        tagCls: "bg-amber-600/90 text-white",
      },
      {
        id: "qr",
        label: "QR",
        box: { x: CERT_ZONES.qr.x, y: CERT_ZONES.qr.y, w: CERT_ZONES.qr.size, h: CERT_ZONES.qr.size },
        cls: "border-sky-400 bg-sky-500/10",
        tagCls: "bg-sky-600/90 text-white",
      },
      {
        id: "certNumber",
        label: t("رقم الشهادة", "Code"),
        box: CERT_ZONES.certNumber,
        cls: "border-fuchsia-400 bg-fuchsia-500/10",
        tagCls: "bg-fuchsia-600/90 text-white",
      },
    ],
    [t],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/admin/certificates/preview?meta=courses", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const rows = (await response.json()) as PreviewCourseOption[];
        if (Array.isArray(rows)) setCourses(rows);
      } catch {
        // Non-fatal: manual title input stays usable.
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setTimeout(() => {
      setActiveParams(form);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [form, autoRefresh]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setRendering(true);
      setRenderError(false);
      const started = performance.now();
      const qs = buildPreviewQuery(activeParams, format, false);
      try {
        const response = await fetch(`/api/admin/certificates/preview?${qs}&_r=${renderSeq}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("render-failed");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const nextUrl = URL.createObjectURL(blob);
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = nextUrl;
        setPreviewUrl(nextUrl);
        setRenderMs(Math.round(performance.now() - started));
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        setRenderError(true);
        notify(t("تعذر توليد معاينة الشهادة.", "Could not render certificate preview."), "error");
      } finally {
        if (!controller.signal.aborted) setRendering(false);
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeParams, format, renderSeq, notify, t]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const handleCourseSelect = useCallback(
    (courseId: string) => {
      setSelectedCourseId(courseId);
      const course = courses.find((c) => c.id === courseId);
      if (!course) return;
      const hasDuration = typeof course.durationSeconds === "number" && course.durationSeconds >= 0;
      const hours = hasDuration ? Math.floor((course.durationSeconds ?? 0) / 3600) : 0;
      const minutes = hasDuration ? Math.floor(((course.durationSeconds ?? 0) % 3600) / 60) : 0;
      const next: PreviewFormState = {
        ...form,
        courseTitle: course.titleAr,
        durationUnknown: !hasDuration,
        hours,
        minutes,
      };
      setForm(next);
      setActiveParams(next);
    },
    [courses, form],
  );

  const applyPreset = useCallback(
    (presetFn: (date: string, code: string) => PreviewFormState) => {
      const next = presetFn(form.date || todayIso(), form.code || DEFAULT_STATE.code);
      setSelectedCourseId("");
      setForm(next);
      setActiveParams(next);
    },
    [form.date, form.code],
  );

  const forceRefresh = useCallback(() => {
    setActiveParams(form);
    setRenderSeq((s) => s + 1);
  }, [form]);

  const resetAll = useCallback(() => {
    const fresh: PreviewFormState = { ...DEFAULT_STATE, date: todayIso() };
    setSelectedCourseId("");
    setForm(fresh);
    setActiveParams(fresh);
    setZoom("fit");
  }, []);

  const pngDownloadUrl = useMemo(
    () => `/api/admin/certificates/preview?${buildPreviewQuery(form, "png", true)}`,
    [form],
  );
  const pdfDownloadUrl = useMemo(
    () => `/api/admin/certificates/preview?${buildPreviewQuery(form, "pdf", true)}`,
    [form],
  );
  const pdfInlineUrl = useMemo(
    () => `/api/admin/certificates/preview?${buildPreviewQuery(activeParams, "pdf", false)}`,
    [activeParams],
  );

  const stepZoom = (dir: -1 | 1) => {
    if (zoom === "fit") {
      setZoom(dir > 0 ? 100 : 75);
      return;
    }
    const idx = ZOOM_STEPS.indexOf(zoom as (typeof ZOOM_STEPS)[number]);
    const nextIdx = Math.min(ZOOM_STEPS.length - 1, Math.max(0, (idx === -1 ? 2 : idx) + dir));
    setZoom(ZOOM_STEPS[nextIdx]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex min-w-0-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-50/60 dark:bg-emerald-950/20 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="font-normal">
            {t(
              "معاينة مباشرة عبر نفس محرّك توليد الشهادات الرسمي للطلاب (PNG وPDF) دون الحاجة لاجتياز أي دورة أو الكتابة في قاعدة البيانات.",
              "Live preview rendered by the exact student certificate engine (PNG & PDF) with zero database writes.",
            )}
          </span>
        </div>
        <div className="flex flex min-w-0-wrap items-center gap-2 shrink-0 text-[13px] text-emerald-700 dark:text-emerald-300">
          <span className="rounded-full border border-emerald-500/30 bg-white/70 dark:bg-gray-900/60 px-2.5 py-0.5 font-medium">
            {CERT_WIDTH} × {CERT_HEIGHT} px
          </span>
          {renderMs !== null && !rendering && !renderError && (
            <span className="rounded-full border border-cyan-500/30 bg-white/70 dark:bg-gray-900/60 px-2.5 py-0.5 font-normal text-cyan-700 dark:text-cyan-300">
              {renderMs} ms
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid min-w-0-cols-12 gap-4 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-4 space-y-4 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-5">
          <div className="flex min-w-0 items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-gray-800">
            <div className="flex min-w-0 items-center gap-2 text-gray-900 dark:text-white">
              <SlidersHorizontal size={16} className="text-emerald-600 dark:text-emerald-400" />
              <span className="text-base font-medium">{t("بيانات الاختبار", "Sample Inputs")}</span>
            </div>
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1 text-[13px] font-normal text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              <RotateCcw size={13} />
              {t("إعادة ضبط", "Reset")}
            </button>
          </div>

          {/* Stress-test Presets */}
          <div>
            <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-gray-600 dark:text-gray-400 mb-2">
              <Sparkles size={13} className="text-cyan-500" />
              {t("قوالب اختبار سريعة للحالات الحرجة", "Quick Stress-Test Presets")}
            </div>
            <div className="flex flex min-w-0-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset.apply)}
                  className="rounded-full border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 px-3 py-1 text-[13px] font-normal text-gray-700 dark:text-gray-200 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                >
                  {t(preset.labelAr, preset.labelEn)}
                </button>
              ))}
            </div>
          </div>

          {/* Real Course Selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {t("استيراد من دورة فعلية", "Load from an existing course")}
            </label>
            <select
              value={selectedCourseId}
              onChange={(e) => handleCourseSelect(e.target.value)}
              className="admin-input w-full text-sm font-normal"
            >
              <option value="">{t("— إدخال يدوي مخصص —", "— Custom manual input —")}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.titleAr}
                </option>
              ))}
            </select>
          </div>

          {/* Student Name */}
          <div>
            <div className="flex min-w-0 items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("اسم الطالب", "Student Name")}
              </label>
              <span className="text-[12px] text-gray-400">{form.studentName.length}/140</span>
            </div>
            <input
              type="text"
              maxLength={140}
              value={form.studentName}
              onChange={(e) => setForm((prev) => ({ ...prev, studentName: e.target.value }))}
              className="admin-input w-full text-sm font-normal"
              placeholder={t("أدخل اسم الطالب...", "Enter student name...")}
            />
          </div>

          {/* Course Title */}
          <div>
            <div className="flex min-w-0 items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("عنوان الدورة", "Course Title")}
              </label>
              <span className="text-[12px] text-gray-400">{form.courseTitle.length}/200</span>
            </div>
            <textarea
              rows={2}
              maxLength={200}
              value={form.courseTitle}
              onChange={(e) => {
                setSelectedCourseId("");
                setForm((prev) => ({ ...prev, courseTitle: e.target.value }));
              }}
              className="admin-input w-full text-sm font-normal resize-none"
              placeholder={t("أدخل عنوان الدورة...", "Enter course title...")}
            />
          </div>

          {/* Score + Auto Grade */}
          <div>
            <div className="flex min-w-0 items-center justify-between gap-2 mb-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("الدرجة والتقييم التلقائي", "Score & Auto Grade")}
              </label>
              <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/25 px-2.5 py-0.5 text-[12px] font-medium text-emerald-700 dark:text-emerald-300">
                {liveScoreText} · {liveGrade}
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={form.score}
                onChange={(e) => setForm((prev) => ({ ...prev, score: Number(e.target.value) }))}
                className="flex-1 accent-emerald-600"
              />
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={form.score}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  const clamped = Number.isFinite(val) ? Math.min(100, Math.max(0, val)) : 0;
                  setForm((prev) => ({ ...prev, score: clamped }));
                }}
                className="admin-input w-20 text-center text-sm font-normal"
              />
            </div>
          </div>

          {/* Completion Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {t("تاريخ الإتمام", "Completion Date")}
            </label>
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
              className="admin-input w-full text-sm font-normal"
            />
          </div>

          {/* Duration */}
          <div>
            <div className="flex min-w-0 items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("مدة الدورة", "Course Duration")}
              </label>
              <label className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 dark:text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.durationUnknown}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, durationUnknown: e.target.checked }))
                  }
                  className="accent-emerald-600 rounded"
                />
                {t("غير محددة", "Unset")}
              </label>
            </div>
            <div className="grid grid min-w-0-cols-2 gap-2">
              <div>
                <span className="block text-[12px] text-gray-500 dark:text-gray-400 mb-1">
                  {t("ساعات", "Hours")}
                </span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  disabled={form.durationUnknown}
                  value={form.hours}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      hours: Math.max(0, Math.min(99, Number(e.target.value) || 0)),
                    }))
                  }
                  className="admin-input w-full text-sm font-normal disabled:opacity-50"
                />
              </div>
              <div>
                <span className="block text-[12px] text-gray-500 dark:text-gray-400 mb-1">
                  {t("دقائق", "Minutes")}
                </span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  disabled={form.durationUnknown}
                  value={form.minutes}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      minutes: Math.max(0, Math.min(59, Number(e.target.value) || 0)),
                    }))
                  }
                  className="admin-input w-full text-sm font-normal disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          {/* Certificate Code */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {t("رمز الشهادة (QR)", "Certificate Code (QR)")}
            </label>
            <div className="flex min-w-0 gap-2">
              <input
                type="text"
                dir="ltr"
                maxLength={32}
                value={form.code}
                onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value }))}
                className="admin-input flex-1 text-sm font-normal text-left"
              />
              <button
                type="button"
                onClick={() => {
                  const next = { ...form, code: makeSampleCode() };
                  setForm(next);
                  setActiveParams(next);
                }}
                title={t("توليد رمز تجريبي جديد", "Generate sample code")}
                className="inline-flex items-center justify-center rounded-xl border border-gray-200 dark:border-gray-700 px-3 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          {/* Auto Refresh & Apply */}
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
            <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-emerald-600 rounded"
              />
              {t("تحديث تلقائي أثناء التعديل", "Auto-refresh on edit")}
            </label>
            <button
              type="button"
              onClick={forceRefresh}
              disabled={rendering}
              className="admin-button w-full inline-flex items-center justify-center gap-2 font-medium disabled:opacity-60"
            >
              <RefreshCw size={15} className={rendering ? "animate-spin" : ""} />
              {rendering
                ? t("جارٍ توليد المعاينة...", "Rendering preview...")
                : t("تحديث المعاينة الآن", "Refresh Preview Now")}
            </button>
          </div>
        </div>

        {/* Live Stage Column */}
        <div className="lg:col-span-8 space-y-3 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-5">
          {/* Toolbar */}
          <div className="flex flex min-w-0-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
            {/* Format Switch */}
            <div className="inline-flex min-w-0 rounded-xl bg-gray-100 dark:bg-gray-800 p-1 gap-1">
              <button
                type="button"
                onClick={() => setFormat("png")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  format === "png"
                    ? "bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <ImageIcon size={14} />
                {t("صورة PNG", "PNG Image")}
              </button>
              <button
                type="button"
                onClick={() => setFormat("pdf")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  format === "pdf"
                    ? "bg-white dark:bg-gray-900 text-cyan-700 dark:text-cyan-300 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <FileText size={14} />
                {t("ملف PDF", "PDF Print")}
              </button>
            </div>

            {/* Overlay & Zoom Controls */}
            <div className="flex flex min-w-0-wrap items-center gap-2">
              {format === "png" && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowZones((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-normal transition-colors ${
                      showZones
                        ? "border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                        : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    <LayoutGrid size={13} />
                    {t("حدود المناطق", "Safe Zones")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWatermark((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-normal transition-colors ${
                      showWatermark
                        ? "border-amber-500/60 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
                        : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    <Eye size={13} />
                    {t("وسم معاينة", "Watermark")}
                  </button>
                  <div className="inline-flex min-w-0 items-center rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => stepZoom(-1)}
                      className="p-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                      title={t("تصغير", "Zoom out")}
                    >
                      <ZoomOut size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom("fit")}
                      className="px-2 py-1 text-[12px] font-normal text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 border-x border-gray-200 dark:border-gray-700"
                    >
                      {zoom === "fit" ? t("ملاءمة", "Fit") : `${zoom}%`}
                    </button>
                    <button
                      type="button"
                      onClick={() => stepZoom(1)}
                      className="p-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                      title={t("تكبير", "Zoom in")}
                    >
                      <ZoomIn size={14} />
                    </button>
                  </div>
                </>
              )}
              {format === "pdf" && (
                <a
                  href={pdfInlineUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-1.5 text-[13px] font-normal text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                >
                  <ExternalLink size={13} />
                  {t("فتح في تبويب جديد", "Open PDF tab")}
                </a>
              )}
            </div>
          </div>

          {/* Viewport */}
          <div className="relative rounded-xl border border-gray-200/80 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-950/80 p-3 sm:p-4 overflow-auto min-h-[340px] flex min-w-0 items-center justify-center">
            {rendering && (
              <div className="absolute top-3 start-3 z-20 inline-flex min-w-0 items-center gap-2 rounded-full border border-emerald-500/30 bg-gray-950/85 px-3 py-1 text-[12px] text-emerald-300 backdrop-blur-sm">
                <RefreshCw size={12} className="animate-spin" />
                {t("جارٍ التحديث...", "Updating...")}
              </div>
            )}

            {renderError ? (
              <div className="text-center py-12 space-y-3">
                <p className="text-sm text-gray-600 dark:text-gray-300">
                  {t("تعذر توليد معاينة الشهادة.", "Could not render certificate preview.")}
                </p>
                <button
                  type="button"
                  onClick={forceRefresh}
                  className="admin-button w-auto px-5 font-medium"
                >
                  {t("إعادة المحاولة", "Retry")}
                </button>
              </div>
            ) : !previewUrl ? (
              <div className="w-full max-w-[920px] aspect-[2464/1728] rounded-lg bg-gray-200/70 dark:bg-gray-800/60 animate-pulse" />
            ) : format === "png" ? (
              <div
                className="relative shrink-0 shadow-2xl shadow-black/25 rounded-lg overflow-hidden bg-white mx-auto"
                style={
                  zoom === "fit"
                    ? { width: "100%", maxWidth: "1040px" }
                    : { width: `${Math.round(1040 * (zoom / 100))}px` }
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt={t("معاينة تصميم الشهادة", "Certificate design preview")}
                  className="block w-full h-auto select-none"
                />

                {showZones && (
                  <div dir="ltr" className="absolute inset-0 pointer-events-none select-none">
                    {guideBoxes.map((item) => (
                      <div
                        key={item.id}
                        className={`absolute border-2 border-dashed ${item.cls}`}
                        style={{
                          left: `${(item.box.x / CERT_WIDTH) * 100}%`,
                          top: `${(item.box.y / CERT_HEIGHT) * 100}%`,
                          width: `${(item.box.w / CERT_WIDTH) * 100}%`,
                          height: `${(item.box.h / CERT_HEIGHT) * 100}%`,
                        }}
                      >
                        <span
                          className={`absolute -top-5 left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] leading-none font-normal ${item.tagCls}`}
                        >
                          {item.label} ({item.box.x},{item.box.y} · {item.box.w}×{item.box.h})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {showWatermark && (
                  <div className="absolute inset-0 pointer-events-none select-none flex min-w-0 items-center justify-center overflow-hidden">
                    <span className="-rotate-12 rounded-2xl border-2 border-amber-500/70 bg-amber-950/35 px-6 py-2 text-lg sm:text-2xl font-medium tracking-wide text-amber-200/90 backdrop-blur-[1px]">
                      {t("نسخة معاينة — غير رسمية", "PREVIEW — UNOFFICIAL")}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <iframe
                key={previewUrl}
                src={previewUrl}
                title={t("معاينة ملف PDF للشهادة", "Certificate PDF preview")}
                className="w-full h-[640px] rounded-lg border border-gray-200 dark:border-gray-700 bg-white"
              />
            )}
          </div>

          {/* Download Action Bar */}
          <div className="flex flex min-w-0-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
            <span className="text-[12px] text-gray-500 dark:text-gray-400">
              {t(
                "الملفات المحمَّلة نظيفة تماماً دون وسم أو حدود (مطابقة للنسخة التي تصل للطالب).",
                "Downloaded files are completely clean (no watermark or guides), identical to student output.",
              )}
            </span>
            <div className="flex flex min-w-0-wrap items-center gap-2">
              <a
                href={pngDownloadUrl}
                download
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
              >
                <Download size={14} />
                {t("تحميل PNG", "Download PNG")}
              </a>
              <a
                href={pdfDownloadUrl}
                download
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/30 px-3.5 py-2 text-sm font-medium text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/40 transition-colors"
              >
                <Download size={14} />
                {t("تحميل PDF", "Download PDF")}
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}