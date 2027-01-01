"use client";
import {
  extractAttendanceIdentity,
  extractDisplayCourseName,
  findDuplicateAttendanceSession,
} from "@/lib/attendance-session-key";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import AttendanceExamStudio from "@/components/admin/AttendanceExamStudio";
import Link from "next/link";
import { ShieldCheck, Sparkles, QrCode, FileText, Save, Share2, Copy, Check, X, Pencil } from "lucide-react";
import QRCode from "qrcode";

type CourseOption = {
  id: string;
  titleAr: string;
};

type ExamOption = {
  id: string;
  courseId: string;
  titleAr: string;
  courseTitleAr?: string;
};

type SessionItem = {
  id: string;
  title: string;
  courseId: string;
  lessonId: string | null;
  standaloneExamId: string | null;
  transcriptText: string | null;
  expiresAt: string;
  isOpen: boolean;
  createdAt: string;
  course: { titleAr: string };
  lesson: { titleAr: string } | null;
  _count: { records: number };
};

type ExamPreviewOption = {
  id?: string;
  optionTextAr?: string;
  textAr?: string;
  isCorrect?: boolean;
};

type ExamPreviewQuestion = {
  id?: string;
  questionTextAr?: string;
  explanationAr?: string | null;
  explanation?: string | null;
  options?: ExamPreviewOption[];
};

type ExamPreview = {
  id: string;
  titleAr?: string;
  titleEn?: string;
  passingScorePercentage?: number;
  maxAttempts?: number | null;
  questions?: ExamPreviewQuestion[];
  quizzes?: ExamPreviewQuestion[];
};
type RosterRecord = {
  id: string;
  status: string;
  method: string;
  verifiedAt: string;
  student: {
    id: string;
    fullName: string | null;
    email: string | null;
    attendanceVerifiedCount: number;
  };
};

function parseLocalDateTime(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec((value || "").trim());
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
  return Number.isFinite(dt.getTime()) ? dt : null;
}

export default function AdminAttendancePage() {
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [records, setRecords] = useState<RosterRecord[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => 0);

  const [courseId, setCourseId] = useState("");
  const [examId, setExamId] = useState("");
  const [title, setTitle] = useState("");
  
  
  const [courseSeries, setCourseSeries] = useState("");
  const [sessionNumber, setSessionNumber] = useState("1");
  const [sessionIndex, setSessionIndex] = useState<Array<{ id: string; title: string }>>([]);
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [scheduleMode, setScheduleMode] = useState<"duration" | "datetime" | "never">("duration");
  const [scheduledEndAt, setScheduledEndAt] = useState(() => {
    const d = new Date(Date.now() + 25 * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
const [transcriptText, setTranscriptText] = useState("");
  const [questionCount, setQuestionCount] = useState(8);
  const [aiStudioOpen, setAiStudioOpen] = useState(true);
  const [questionFormat, setQuestionFormat] = useState<"mcq" | "mixed" | "true_false">("mixed");
  const [optionsCount, setOptionsCount] = useState(4);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [diacriticsMode, setDiacriticsMode] = useState<"none" | "light" | "full">("full");
  const [defaultPoints, setDefaultPoints] = useState(1);
  const [focusInstructions, setFocusInstructions] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  const [latestCode, setLatestCode] = useState<string | null>(null);
  const [sessionCodes, setSessionCodes] = useState<Record<string, string>>({});
  const [shareSessionId, setShareSessionId] = useState<string | null>(null);
  const [shareSessionFallback, setShareSessionFallback] = useState<SessionItem | null>(null);
  const [shareIncludeCode, setShareIncludeCode] = useState(true);
  const [shareQrDataUrl, setShareQrDataUrl] = useState<string>("");
  const [shareCopied, setShareCopied] = useState<string | null>(null);
  const [shareRotating, setShareRotating] = useState(false);
  const [editSessionId, setEditSessionId] = useState<string | null>(null);
  const [editSessionFallback, setEditSessionFallback] = useState<SessionItem | null>(null);
  const [editSessionTitle, setEditSessionTitle] = useState("");
  const [editSessionCourseId, setEditSessionCourseId] = useState("");
  const [editSessionExamId, setEditSessionExamId] = useState("");
  const [editSessionIsOpen, setEditSessionIsOpen] = useState(true);
  const [editSessionScheduleMode, setEditSessionScheduleMode] = useState<"keep" | "duration" | "datetime" | "never">("keep");
  const [editSessionDurationMinutes, setEditSessionDurationMinutes] = useState(25);
  const [editSessionScheduledEndAt, setEditSessionScheduledEndAt] = useState("");
  const [editSessionSaving, setEditSessionSaving] = useState(false);
  const [editSessionError, setEditSessionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);
  const [examModalLoading, setExamModalLoading] = useState(false);
  const [examPreview, setExamPreview] = useState<ExamPreview | null>(null);
  const [editExamTitle, setEditExamTitle] = useState("");
  const [editPassingScore, setEditPassingScore] = useState(60);
  const [editMaxAttempts, setEditMaxAttempts] = useState(1);
  const [savingExamSettings, setSavingExamSettings] = useState(false);
  const [examModalNotice, setExamModalNotice] = useState<string | null>(null);

  const filteredExams = useMemo(() => {
    if (!courseId) return exams;
    return exams.filter((exam) => exam.courseId === courseId);
  }, [exams, courseId]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? null,
    [sessions, selectedId]
  );

  const portalUrl = useMemo(() => {
    if (typeof window === "undefined") return "https://www.syraj.me/attendance";
    return `${window.location.origin}/attendance`;
  }, []);

  const shareSession = useMemo(() => {
    if (!shareSessionId) return null;
    return sessions.find((s) => s.id === shareSessionId) ?? shareSessionFallback;
  }, [shareSessionId, sessions, shareSessionFallback]);

  const editSession = useMemo(() => {
    if (!editSessionId) return null;
    return sessions.find((s) => s.id === editSessionId) ?? editSessionFallback;
  }, [editSessionId, sessions, editSessionFallback]);

  const sortedEditExams = useMemo(() => {
    if (!editSessionCourseId) return exams;
    return [...exams].sort((a, b) => {
      const aMatch = a.courseId === editSessionCourseId ? 0 : 1;
      const bMatch = b.courseId === editSessionCourseId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.titleAr.localeCompare(b.titleAr, "ar");
    });
  }, [exams, editSessionCourseId]);

  const shareSessionCode = shareSession ? (sessionCodes[shareSession.id] ?? null) : null;

  const shareUrl = useMemo(() => {
    if (!shareSession) return "";
    const params = new URLSearchParams();
    params.set("session", shareSession.id);
    if (shareIncludeCode && shareSessionCode) {
      params.set("code", shareSessionCode);
    }
    return `${portalUrl}?${params.toString()}`;
  }, [shareSession, shareIncludeCode, shareSessionCode, portalUrl]);

  const shareMessage = useMemo(() => {
    if (!shareSession || !shareUrl) return "";
    const lines = [
      `رابط تسجيل حضور جلسة: *${shareSession.title}*`,
      `الدورة: ${shareSession.course.titleAr}`,
      "",
      shareUrl,
    ];
    if (shareSessionCode) {
      lines.push("", `رمز الحضور: ${shareSessionCode}`);
    }
    return lines.join("\n");
  }, [shareSession, shareUrl, shareSessionCode]);

  async function loadOptions() {
    const [coursesRes, examsRes] = await Promise.all([
      fetch("/api/admin/courses", { cache: "no-store" }),
      fetch("/api/admin/exams", { cache: "no-store" }),
    ]);

    if (coursesRes.ok) {
      const data = (await coursesRes.json()) as { courses?: CourseOption[] };
      const list = data.courses ?? [];
      setCourses(list);
      if (list.length > 0) {
        setCourseId((prev) => prev || list[0].id);
      }
    }

    if (examsRes.ok) {
      const data = (await examsRes.json()) as ExamOption[] | { exams?: ExamOption[] };
      const list = Array.isArray(data) ? data : data.exams ?? [];
      setExams(list);
    }
  }

  async function loadSessions() {
    const res = await fetch("/api/admin/attendance/sessions", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { sessions?: SessionItem[] };
    setSessions(data.sessions ?? []);
  }

  async function loadRoster(sessionId: string) {
    setSelectedId(sessionId);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      session?: {
        records?: RosterRecord[];
        transcriptText?: string | null;
        standaloneExamId?: string | null;
      };
    };
    setRecords(data.session?.records ?? []);
    if (typeof data.session?.transcriptText === "string") {
      setTranscriptText(data.session.transcriptText);
    }
    if (data.session?.standaloneExamId) {
      setExamId(data.session.standaloneExamId);
    }
  }

  useEffect(() => {
    const id = window.setTimeout(() => {
      setNowMs(Date.now());
      void Promise.all([loadOptions(), loadSessions()]);
    }, 0);
    const tick = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(id);
      window.clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    if (!portalUrl) return;
    QRCode.toDataURL(portalUrl, { width: 180, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [portalUrl]);

  useEffect(() => {
    if (!shareUrl) {
      const id = window.setTimeout(() => setShareQrDataUrl(""), 0);
      return () => window.clearTimeout(id);
    }
    let active = true;
    QRCode.toDataURL(shareUrl, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setShareQrDataUrl(url);
      })
      .catch(() => {
        if (active) setShareQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [shareUrl]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/admin/attendance/sessions?index=1");
        if (!res.ok) return;
        const data = (await res.json()) as { items?: Array<{ id: string; title: string }> };
        if (active && Array.isArray(data.items)) {
          setSessionIndex(data.items);
        }
      } catch {
        // Keep fallback list on transient network failure.
      }
    })();
    return () => {
      active = false;
    };
  }, [sessions]);

  const allSessionRefs = useMemo(
    () => (sessionIndex.length >= sessions.length ? sessionIndex : sessions),
    [sessionIndex, sessions]
  );

  const existingCourseNames = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of allSessionRefs) {
      const { courseKey } = extractAttendanceIdentity(s.title);
      if (!courseKey || seen.has(courseKey)) continue;
      const display = extractDisplayCourseName(s.title);
      if (display) seen.set(courseKey, display);
    }
    return Array.from(seen.values());
  }, [allSessionRefs]);

  const councilAvailability = useMemo(() => {
    const targetCourseKey = extractAttendanceIdentity(courseSeries).courseKey;
    const usedSet = new Set<number>();

    if (targetCourseKey) {
      for (const s of allSessionRefs) {
        const identity = extractAttendanceIdentity(s.title);
        if (identity.courseKey !== targetCourseKey) continue;
        const parsed = Number.parseInt(identity.councilNumber, 10);
        if (Number.isInteger(parsed) && parsed > 0) {
          usedSet.add(parsed);
        }
      }
    }

    const usedNumbers = Array.from(usedSet).sort((a, b) => a - b);
    const maxUsed = usedNumbers.length > 0 ? usedNumbers[usedNumbers.length - 1] : 0;
    const nextStart = maxUsed + 1;

    const nextNumbers: string[] = [];
    for (let n = nextStart; n < nextStart + 50; n += 1) {
      nextNumbers.push(String(n));
    }

    const gapNumbers: string[] = [];
    for (let n = 1; n < nextStart; n += 1) {
      if (!usedSet.has(n)) gapNumbers.push(String(n));
    }

    return {
      usedNumbers,
      nextStart: String(nextStart),
      nextNumbers,
      gapNumbers,
      allowedSet: new Set([...nextNumbers, ...gapNumbers]),
    };
  }, [allSessionRefs, courseSeries]);

  const effectiveSessionNumber = councilAvailability.allowedSet.has(sessionNumber)
    ? sessionNumber
    : councilAvailability.nextStart;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setLatestCode(null);

    let schedulePayload:
      | { scheduleMode: "never" }
      | { scheduleMode: "datetime"; expiresAt: string }
      | { scheduleMode: "duration"; durationMinutes: number };
    if (scheduleMode === "never") {
      schedulePayload = { scheduleMode: "never" };
    } else if (scheduleMode === "datetime") {
      const parsedEnd = parseLocalDateTime(scheduledEndAt);
      if (!parsedEnd || parsedEnd.getTime() <= Date.now() + 60_000) {
        setMessage("اختر تاريخ ووقت انتهاء صالحًا في المستقبل (دقيقة على الأقل).");
        return;
      }
      schedulePayload = { scheduleMode: "datetime", expiresAt: parsedEnd.toISOString() };
    } else {
      if (!Number.isFinite(durationMinutes) || durationMinutes < 2 || durationMinutes > 1440) {
        setMessage("المدة بالدقائق يجب أن تكون بين 2 و1440 دقيقة.");
        return;
      }
      schedulePayload = { scheduleMode: "duration", durationMinutes };
    }

    const nextTitle =
      [
        courseSeries.trim(),
        effectiveSessionNumber.trim() ? "المجلس " + effectiveSessionNumber.trim() : "",
        sessionDate,
      ]
        .filter(Boolean)
        .join(" — ") || title.trim();

    const duplicateSession = findDuplicateAttendanceSession(allSessionRefs, nextTitle);
    if (duplicateSession) {
      setMessage(
        `لا يمكن إنشاء المجلس: يوجد مجلس محفوظ بالفعل بنفس الاسم والرقم («${duplicateSession.title}»). غيّر اسم الدورة الحضورية أو رقم المجلس.`
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/attendance/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: (courseId || courses[0]?.id || "").trim(),
          examId: examId.trim() || null,
          transcriptText: transcriptText.trim() || null,
          title: nextTitle,
          ...schedulePayload,
        }),
      });
      const data = (await res.json()) as { code?: string; error?: string; session?: SessionItem };
      if (!res.ok) {
        setMessage(data.error ?? "تعذر إنشاء الجلسة.");
        return;
      }
      setLatestCode(data.code ?? null);
      if (data.session?.id && data.code) {
        const createdSessionId = data.session.id;
        const createdCode = data.code;
        setSessionCodes((prev) => ({ ...prev, [createdSessionId]: createdCode }));
      }
      setTitle("");
      setMessage("تم إنشاء الجلسة وتوليد الرمز بنجاح.");
      await loadSessions();
      if (data.session?.id) {
        await loadRoster(data.session.id);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(sessionId: string, action: "close" | "open" | "rotate" | "extend") {
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, extraMinutes: 15 }),
    });
    const data = (await res.json()) as { code?: string; error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر تحديث الجلسة.");
      return;
    }
    if (action === "rotate" && data.code) {
      const rotatedCode = data.code;
      setLatestCode(rotatedCode);
      setSessionCodes((prev) => ({ ...prev, [sessionId]: rotatedCode }));
      setMessage(`تم تدوير الرمز للجلسة. الرمز الجديد: ${rotatedCode}`);
    } else {
      setMessage("تم تحديث حالة الجلسة بنجاح.");
    }
    await loadSessions();
    if (selectedId === sessionId) {
      await loadRoster(sessionId);
    }
  }

  function openShareModal(session: SessionItem) {
    setShareSessionId(session.id);
    setShareSessionFallback(session);
    setShareIncludeCode(Boolean(sessionCodes[session.id]));
    setShareCopied(null);
  }

  function closeShareModal() {
    setShareSessionId(null);
    setShareSessionFallback(null);
    setShareCopied(null);
  }

  async function copyShareValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setShareCopied(key);
    window.setTimeout(() => {
      setShareCopied((curr) => (curr === key ? null : curr));
    }, 2000);
  }

  async function handleRotateInShareModal() {
    if (!shareSession) return;
    setShareRotating(true);
    try {
      await handleAction(shareSession.id, "rotate");
      setShareIncludeCode(true);
    } finally {
      setShareRotating(false);
    }
  }

  function formatLocalInput(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function openEditModal(session: SessionItem) {
    setEditSessionId(session.id);
    setEditSessionFallback(session);
    setEditSessionTitle(session.title);
    setEditSessionCourseId(session.courseId);
    setEditSessionExamId(session.standaloneExamId ?? "");
    setEditSessionIsOpen(session.isOpen);
    setEditSessionScheduleMode("keep");
    setEditSessionDurationMinutes(25);
    const exp = new Date(session.expiresAt);
    const noExpiry = exp.getUTCFullYear() >= 2099;
    const defaultEnd =
      !noExpiry && Number.isFinite(exp.getTime()) && exp.getTime() > Date.now() + 60_000
        ? exp
        : new Date(Date.now() + 25 * 60_000);
    setEditSessionScheduledEndAt(formatLocalInput(defaultEnd));
    setEditSessionError(null);
  }

  function closeEditModal() {
    setEditSessionId(null);
    setEditSessionFallback(null);
    setEditSessionError(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editSession) return;
    setEditSessionError(null);

    const nextTitle = editSessionTitle.trim();
    if (!nextTitle) {
      setEditSessionError("عنوان الجلسة مطلوب.");
      return;
    }
    if (!editSessionCourseId) {
      setEditSessionError("يرجى اختيار الدورة المرتبطة.");
      return;
    }

    if (nextTitle !== editSession.title) {
      const dup = findDuplicateAttendanceSession(allSessionRefs, nextTitle, editSession.id);
      if (dup) {
        setEditSessionError(
          `يوجد مجلس آخر محفوظ بالفعل بنفس الاسم والرقم («${dup.title}»). غيّر اسم الدورة الحضورية أو رقم المجلس.`
        );
        return;
      }
    }

    const payload: {
      action: "update";
      title: string;
      courseId: string;
      standaloneExamId: string | null;
      isOpen: boolean;
      scheduleMode: "keep" | "duration" | "datetime" | "never";
      durationMinutes?: number;
      expiresAt?: string;
    } = {
      action: "update",
      title: nextTitle,
      courseId: editSessionCourseId,
      standaloneExamId: editSessionExamId.trim() || null,
      isOpen: editSessionIsOpen,
      scheduleMode: editSessionScheduleMode,
    };

    if (editSessionScheduleMode === "datetime") {
      const parsedEnd = parseLocalDateTime(editSessionScheduledEndAt);
      if (!parsedEnd || parsedEnd.getTime() <= Date.now() + 60_000) {
        setEditSessionError("اختر تاريخ ووقت انتهاء صالحًا في المستقبل (دقيقة على الأقل).");
        return;
      }
      payload.expiresAt = parsedEnd.toISOString();
    } else if (editSessionScheduleMode === "duration") {
      if (
        !Number.isFinite(editSessionDurationMinutes) ||
        editSessionDurationMinutes < 2 ||
        editSessionDurationMinutes > 1440
      ) {
        setEditSessionError("المدة بالدقائق يجب أن تكون بين 2 و1440 دقيقة.");
        return;
      }
      payload.durationMinutes = editSessionDurationMinutes;
    }

    setEditSessionSaving(true);
    try {
      const res = await fetch(`/api/admin/attendance/sessions/${editSession.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setEditSessionError(data.error ?? "تعذر حفظ تعديلات الجلسة.");
        return;
      }

      const targetId = editSession.id;
      const nextExam = payload.standaloneExamId ?? "";
      setSessionIndex((prev) =>
        prev.map((item) => (item.id === targetId ? { ...item, title: nextTitle } : item))
      );
      setMessage("تم تعديل بيانات الجلسة بنجاح.");
      closeEditModal();
      await loadSessions();
      if (selectedId === targetId) {
        setExamId(nextExam);
        await loadRoster(targetId);
      }
    } catch {
      setEditSessionError("تعذر الاتصال بالخادم أثناء حفظ التعديلات.");
    } finally {
      setEditSessionSaving(false);
    }
  }

  async function handleDelete(sessionId: string, sessionTitle: string) {
    if (typeof window !== "undefined") {
      const ok = window.confirm(`هل أنت متأكد من حذف الجلسة "${sessionTitle}" وسجلات حضورها؟`);
      if (!ok) return;
    }
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${sessionId}`, {
      method: "DELETE",
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر حذف الجلسة.");
      return;
    }
    if (selectedId === sessionId) {
      setSelectedId(null);
      setRecords([]);
    }
    if (shareSessionId === sessionId) {
      setShareSessionId(null);
      setShareSessionFallback(null);
    }
    if (editSessionId === sessionId) {
      setEditSessionId(null);
      setEditSessionFallback(null);
    }
    setSessionCodes((prev) => {
      if (!(sessionId in prev)) return prev;
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
    setMessage("تم حذف الجلسة بنجاح.");
    await loadSessions();
  }
  function extractExamId(payload: unknown): string | null {
    if (!payload || typeof payload !== "object") return null;
    const obj = payload as Record<string, unknown>;
    const nested = obj.exam && typeof obj.exam === "object" ? (obj.exam as Record<string, unknown>) : null;
    const candidate = obj.examId ?? obj.id ?? nested?.id ?? null;
    return typeof candidate === "string" && candidate.trim().length > 0 ? candidate : null;
  }

  function normalizeExamPreview(payload: unknown, fallbackId: string): ExamPreview {
    const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const src = obj.exam && typeof obj.exam === "object" ? (obj.exam as Record<string, unknown>) : obj;
    const rawList =
      (Array.isArray(src.questions) ? src.questions : null) ??
      (Array.isArray(src.quizzes) ? src.quizzes : null) ??
      (Array.isArray(src.items) ? src.items : null) ??
      [];
    return {
      id: typeof src.id === "string" && src.id ? src.id : fallbackId,
      titleAr: typeof src.titleAr === "string" ? src.titleAr : "الاختبار المولّد للمجلس",
      titleEn: typeof src.titleEn === "string" ? src.titleEn : undefined,
      passingScorePercentage:
        typeof src.passingScorePercentage === "number" ? src.passingScorePercentage : 60,
      maxAttempts: typeof src.maxAttempts === "number" ? src.maxAttempts : 1,
      questions: rawList as ExamPreviewQuestion[],
    };
  }

  async function handleOpenExamModal(targetExamId: string) {
    if (!targetExamId) return;
    setExamModalLoading(true);
    setExamModalNotice(null);
    try {
      const res = await fetch(`/api/admin/exams/${targetExamId}`, { cache: "no-store" });
      if (!res.ok) {
        setMessage("تعذر تحميل تفاصيل الاختبار.");
        return;
      }
      const raw = await res.json();
      const data = normalizeExamPreview(raw, targetExamId);
      setExamPreview(data);
      setEditExamTitle(data.titleAr ?? "");
      setEditPassingScore(data.passingScorePercentage ?? 60);
      setEditMaxAttempts(data.maxAttempts ?? 1);
    } catch {
      setMessage("تعذر تحميل تفاصيل الاختبار.");
    } finally {
      setExamModalLoading(false);
    }
  }
  async function handleSaveExamSettings() {
    if (!examPreview?.id) return;
    setSavingExamSettings(true);
    setExamModalNotice(null);
    try {
      const res = await fetch(`/api/admin/exams/${examPreview.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titleAr: editExamTitle.trim() || examPreview.titleAr,
          passingScorePercentage: Math.min(Math.max(Number(editPassingScore) || 60, 0), 100),
          maxAttempts: Math.min(Math.max(Number(editMaxAttempts) || 1, 1), 20),
        }),
      });
      if (!res.ok) {
        setExamModalNotice("تعذر حفظ إعدادات الاختبار.");
        return;
      }
      setExamPreview((prev) =>
        prev
          ? {
              ...prev,
              titleAr: editExamTitle.trim() || prev.titleAr,
              passingScorePercentage: Number(editPassingScore) || 60,
              maxAttempts: Number(editMaxAttempts) || 1,
            }
          : prev
      );
      setExamModalNotice("تم حفظ إعدادات الاختبار بنجاح.");
      await loadOptions();
    } finally {
      setSavingExamSettings(false);
    }
  }

async function handleSaveTranscript() {
    if (!selectedId) {
      setMessage("اختر جلسة أولًا لحفظ التفريغ.");
      return;
    }
    setMessage(null);
    const res = await fetch(`/api/admin/attendance/sessions/${selectedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_transcript",
        transcriptText,
        standaloneExamId: examId || null,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMessage(data.error ?? "تعذر حفظ التفريغ.");
      return;
    }
    setMessage("تم حفظ تفريغ درس الحصة الحضورية بنجاح.");
    await loadSessions();
  }

  async function handleGenerateAiExam() {
    if (!transcriptText.trim() || transcriptText.trim().length < 40) {
      setMessage("أدخل تفريغًا واضحًا لدرس الحصة (40 حرفًا على الأقل) لتوليد الأسئلة.");
      return;
    }
    setAiLoading(true);
    setMessage(null);
    try {
      const targetCourseId = courseId || courses[0]?.id;
      if (!targetCourseId) {
        setMessage("تعذر تحديد دورة مرجعية لتوليد الاختبار.");
        return;
      }

      const examTitle = selectedSession
        ? `اختبار مجلس: ${selectedSession.title}`
        : `اختبار حضوري مستقل (${new Date().toLocaleDateString("ar-DZ")})`;

      const createRes = await fetch("/api/admin/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId,
          titleAr: examTitle,
          titleEn: "Attendance Session Exam",
          passingScorePercentage: 60,
          maxAttempts: 1,
        }),
      });
      const createdExam = (await createRes.json()) as { id?: string; error?: string };
      if (!createRes.ok || !createdExam.id) {
        setMessage(createdExam.error ?? "تعذر إنشاء الاختبار المستقل.");
        return;
      }

      const aiRes = await fetch("/api/admin/exams/generate-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId,
          avoidExamId: createdExam.id,
          sourceMode: "text",
          sourceText: transcriptText,
          questionCount,
          questionFormat,
          difficulty,
          diacriticsMode,
          questionStyles: ["recall", "comprehension"],
          strictSourceOnly: true,
          qualityReview: true,
          includeExplanation: true,
          shuffleOptions: true,
          optionsCount,
          defaultPoints,
          focusInstructions,
          suggestTitle: false,
        }),
      });
      const aiData = (await aiRes.json()) as {
        error?: string;
        count?: number;
        suggestedTitleAr?: string;
        suggestedTitleEn?: string;
        questions?: ExamPreviewQuestion[];
      };
      if (!aiRes.ok) {
        setMessage(aiData.error ?? "تعذر توليد الأسئلة بالذكاء الاصطناعي.");
        return;
      }

      setExamId(createdExam.id);
      const generatedList = Array.isArray(aiData.questions) ? aiData.questions : [];
      if (generatedList.length > 0) {
        const directTitle = aiData.suggestedTitleAr?.trim() || "الاختبار المولّد للمجلس";
        setExamPreview({
          id: createdExam.id,
          titleAr: directTitle,
          titleEn: aiData.suggestedTitleEn,
          passingScorePercentage: editPassingScore || 60,
          maxAttempts: editMaxAttempts || 1,
          questions: generatedList,
        });
        setEditExamTitle(directTitle);
      }
      void handleOpenExamModal(createdExam.id);
      if (selectedId) {
        await fetch(`/api/admin/attendance/sessions/${selectedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_transcript",
            transcriptText,
            standaloneExamId: createdExam.id,
          }),
        });
      }

      await Promise.all([loadOptions(), loadSessions()]);
      setMessage("تم انشاء الاختبار");
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <main dir="rtl" className="min-h-screen bg-[#0b1116] text-slate-100 px-4 py-10">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="rounded-2xl border border-slate-800 bg-[#111922] p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">إدارة جلسات الحضور والاختبارات الحضورية</h1>
            <p className="mt-1 text-sm text-slate-400">
              أنشئ مجلسًا حضوريًا مستقلًا، فرّغ الدرس وولّد الأسئلة بالذكاء الاصطناعي، وراقب نشاط الطلاب وشارة التوثيق.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowQr((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <QrCode className="h-4 w-4" />
            {showQr ? "إخفاء QR القاعة" : "عرض QR القاعة"}
          </button>
        </header>

        {showQr ? (
          <section className="rounded-2xl border border-emerald-500/30 bg-[#111922] p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="text-base font-bold text-emerald-300">رمز QR السريع لبوابة الحضور</div>
              <p className="text-sm text-slate-300">
                يمسح الطلاب هذا الرمز للدخول إلى <span dir="ltr" className="font-mono text-emerald-300">{portalUrl}</span> ثم يُدخلون الرمز المخصص منك.
              </p>
              {latestCode ? (
                <div className="text-xs text-amber-300">
                  الرمز النشط حاليًا: <span dir="ltr" className="font-mono font-bold tracking-widest">{latestCode}</span>
                </div>
              ) : null}
            </div>
            <img
              src={qrDataUrl || undefined}
              alt="QR بوابة الحضور"
              width={180}
              height={180}
              className="rounded-xl border border-slate-700 bg-white p-2"
            />
          </section>
        ) : null}

        <section className="rounded-2xl border border-emerald-500/20 bg-[#111922] p-6">
          <h2 className="mb-4 text-lg font-semibold text-emerald-300">إنشاء جلسة حضور جديدة</h2>
          <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 w-full">
              <div className="space-y-1">
                <label className="block text-xs text-slate-400">1. اسم الدورة الحضورية</label>
                <input
                  type="text"
                  required
                  list="attendance-course-series-list"
                  value={courseSeries}
                  onChange={(e) => setCourseSeries(e.target.value)}
                  placeholder="مثال: شرح كتاب التوحيد"
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400"
                />
                <datalist id="attendance-course-series-list">
                  {existingCourseNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-slate-400">2. رقم المجلس</label>
                <select
                  required
                  value={effectiveSessionNumber}
                  onChange={(e) => setSessionNumber(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark] tabular-nums"
                >
                  {councilAvailability.nextNumbers.map((num) => (
                    <option key={num} value={num}>
                      {num}
                    </option>
                  ))}
                  {councilAvailability.gapNumbers.length > 0 ? (
                    <optgroup label="أرقام غير مستخدمة">
                      {councilAvailability.gapNumbers.map((num) => (
                        <option key={num} value={num}>
                          {num}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                {councilAvailability.usedNumbers.length > 0 ? (
                  <p className="text-[11px] text-slate-400">
                    المنشأ مسبقًا:{" "}
                    <span dir="ltr" className="font-mono text-emerald-300">
                      {councilAvailability.usedNumbers.join(", ")}
                    </span>
                  </p>
                ) : null}
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-slate-400">3. تاريخ المجلس</label>
                <input
                  type="date"
                  required
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400 [color-scheme:dark]"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs text-slate-400">4. مدة الجلسة المجدولة</label>
                  <div className="inline-flex flex-wrap rounded-lg border border-slate-700 bg-[#0b1116] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setScheduleMode("duration")}
                      className={`rounded-md px-2 py-0.5 whitespace-nowrap transition-colors ${scheduleMode === "duration" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-white"}`}
                    >
                      بالدقائق
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleMode("datetime");
                        const parsed = parseLocalDateTime(scheduledEndAt);
                        if (!parsed || parsed.getTime() <= Date.now() + 60_000) {
                          const d = new Date(Date.now() + Math.max(durationMinutes || 25, 10) * 60_000);
                          const pad = (n: number) => String(n).padStart(2, "0");
                          setScheduledEndAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
                        }
                      }}
                      className={`rounded-md px-2 py-0.5 whitespace-nowrap transition-colors ${scheduleMode === "datetime" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-white"}`}
                    >
                      وقت انتهاء
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleMode("never")}
                      className={`rounded-md px-2 py-0.5 whitespace-nowrap transition-colors ${scheduleMode === "never" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-white"}`}
                    >
                      دون انتهاء صلاحية
                    </button>
                  </div>
                </div>
                {scheduleMode === "duration" ? (
                  <div className="space-y-1.5">
                    <input
                      type="number"
                      min={2}
                      max={1440}
                      value={durationMinutes === 0 ? "" : durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value === "" ? 0 : Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2.5 text-sm outline-none focus:border-emerald-400 tabular-nums"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[15, 25, 45, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDurationMinutes(m)}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] transition-colors ${durationMinutes === m ? "border-emerald-500 bg-emerald-500/20 text-emerald-300" : "border-slate-700 text-slate-400 hover:border-slate-500"}`}
                        >
                          {m} د
                        </button>
                      ))}
                    </div>
                  </div>
                ) : scheduleMode === "never" ? (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs leading-relaxed text-emerald-200">
                    تبقى الجلسة مفتوحة لاستقبال الحضور دون انتهاء تلقائي حتى تضغط زر{" "}
                    <span className="font-semibold text-white">«إغلاق»</span> يدويًا.
                  </div>
                ) : (
                  <div className="space-y-1">
                    <input
                    type="datetime-local"
                    required
                    value={scheduledEndAt}
                    onChange={(e) => setScheduledEndAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3 py-2.5 text-sm outline-none focus:border-emerald-400 [color-scheme:dark] tabular-nums"
                  />
                    {(() => {
                      const parsed = parseLocalDateTime(scheduledEndAt);
                      if (!parsed || nowMs <= 0) return null;
                      const diffMin = Math.round((parsed.getTime() - nowMs) / 60_000);
                      if (diffMin <= 0) {
                        return <p className="text-[11px] text-rose-400">هذا الموعد في الماضي — اختر وقتًا قادمًا.</p>;
                      }
                      const h = Math.floor(diffMin / 60);
                      const m = diffMin % 60;
                      const durLabel = h > 0 ? `${h} س ${m} د` : `${m} د`;
                      const endLabel = parsed.toLocaleString("en-GB", {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hourCycle: "h23",
                      });
                      return (
                        <p className="text-[11px] text-emerald-300">
                          ينتهي: <span dir="ltr" className="font-mono">{endLabel}</span> ({durLabel})
                        </p>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {loading ? "جاري الإنشاء..." : "توليد رمز الجلسة وفتحها"}
              </button>
            </div>
          </form>

          {latestCode ? (
            <div className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-center">
              <div className="text-xs text-emerald-200">رمز الجلسة النشط (يُعرض مرة واحدة)</div>
              <div dir="ltr" className="mt-1 font-mono text-3xl font-bold tracking-[0.35em] text-emerald-300">
                {latestCode}
              </div>
            </div>
          ) : null}

          {message ? (
            <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-sm text-slate-200">
              {message}
            </div>
          ) : null}
        </section>

        {shareSession ? (
          <div
            onClick={closeShareModal}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          >
            <div
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-emerald-500/30 bg-[#111922] p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-300">مشاركة الجلسة مع الطلاب</div>
                  <h3 className="mt-1 text-base font-bold text-white break-words">{shareSession.title}</h3>
                  <div className="mt-0.5 text-xs text-slate-400">الدورة: {shareSession.course.titleAr}</div>
                </div>
                <button
                  type="button"
                  onClick={closeShareModal}
                  aria-label="إغلاق نافذة المشاركة"
                  className="shrink-0 rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {shareSessionCode ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-emerald-200">رمز الجلسة النشط</div>
                      <div dir="ltr" className="font-mono text-xl font-bold tracking-[0.3em] text-emerald-300">
                        {shareSessionCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyShareValue("code", shareSessionCode)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-[#0b1116] px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                    >
                      {shareCopied === "code" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {shareCopied === "code" ? "تم النسخ" : "نسخ الرمز"}
                    </button>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shareIncludeCode}
                      onChange={(e) => setShareIncludeCode(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                    />
                    <span>
                      تضمين رمز الحضور في الرابط (يُعبّأ تلقائيًا للطلاب).
                      <span className="block text-[11px] text-amber-200/85">
                        تنبيه: أي شخص يصله الرابط مع الرمز سيتمكن من توثيق حضوره ما دامت الجلسة مفتوحة.
                      </span>
                    </span>
                  </label>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100 space-y-2.5">
                  <p>
                    رمز الجلسة محفوظ مشفّرًا ولا يمكن استرجاعه بعد تحديث الصفحة. يمكنك مشاركة رابط
                    الجلسة الآن وإرسال الرمز للطلاب، أو توليد رمز جديد لتضمينه تلقائيًا داخل الرابط.
                  </p>
                  <button
                    type="button"
                    disabled={shareRotating}
                    onClick={() => void handleRotateInShareModal()}
                    className="rounded-lg border border-amber-400/50 bg-[#0b1116] px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
                  >
                    {shareRotating ? "جاري توليد رمز جديد..." : "تدوير الرمز وتضمينه في الرابط"}
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">الرابط المباشر للجلسة</div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-[#0b1116] px-3 py-2 font-mono text-xs text-emerald-300 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void copyShareValue("url", shareUrl)}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    {shareCopied === "url" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {shareCopied === "url" ? "تم النسخ" : "نسخ الرابط"}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  إرسال عبر واتساب
                </a>
                <button
                  type="button"
                  onClick={() => void copyShareValue("msg", shareMessage)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0b1116] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400"
                >
                  {shareCopied === "msg" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {shareCopied === "msg" ? "تم نسخ الرسالة" : "نسخ رسالة جاهزة"}
                </button>
                {typeof navigator !== "undefined" && typeof navigator.share === "function" ? (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator
                        .share({
                          title: shareSession.title,
                          text: shareMessage,
                          url: shareUrl,
                        })
                        .catch(() => null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0b1116] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400"
                  >
                    مشاركة الجهاز
                  </button>
                ) : null}
              </div>

              {shareQrDataUrl ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-[#0b1116] p-4">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <QrCode className="h-3.5 w-3.5 text-emerald-300" />
                    رمز QR الخاص بهذه الجلسة
                  </div>
                  <img
                    src={shareQrDataUrl}
                    alt={`QR جلسة ${shareSession.title}`}
                    className="h-44 w-44 rounded-lg bg-white p-2"
                  />
                  <a
                    href={shareQrDataUrl}
                    download={`session-${shareSession.id.slice(0, 8)}-qr.png`}
                    className="text-xs font-semibold text-emerald-300 underline underline-offset-4 hover:text-emerald-200"
                  >
                    تحميل صورة QR
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {editSession ? (
          <div
            onClick={closeEditModal}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          >
            <form
              dir="rtl"
              onSubmit={(e) => void handleSaveEdit(e)}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#111922] p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-300">تعديل بيانات الجلسة</div>
                  <h3 className="mt-1 text-base font-bold text-white break-words">{editSession.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={closeEditModal}
                  aria-label="إغلاق نافذة التعديل"
                  className="shrink-0 rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <label className="block space-y-1.5 text-xs text-slate-300">
                <span>عنوان الجلسة / المجلس</span>
                <input
                  type="text"
                  required
                  value={editSessionTitle}
                  onChange={(e) => setEditSessionTitle(e.target.value)}
                  placeholder="مثال: شرح الأربعين النووية — المجلس 35 — 2027-01-01"
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
                />
                <span className="block text-[11px] text-slate-400">
                  يفضّل الإبقاء على الصيغة: اسم الدورة الحضورية — المجلس رقم — التاريخ.
                </span>
              </label>

              <label className="block space-y-1.5 text-xs text-slate-300">
                <span>الدورة المرتبطة</span>
                <select
                  required
                  value={editSessionCourseId}
                  onChange={(e) => setEditSessionCourseId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark]"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.titleAr}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-xs text-slate-300">
                <span>الاختبار المرتبط</span>
                <select
                  value={editSessionExamId}
                  onChange={(e) => setEditSessionExamId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark]"
                >
                  <option value="">بدون اختبار مرتبط</option>
                  {sortedEditExams.map((ex) => {
                    const otherCourse =
                      ex.courseId !== editSessionCourseId
                        ? ` — (${ex.courseTitleAr || courses.find((c) => c.id === ex.courseId)?.titleAr || "دورة أخرى"})`
                        : "";
                    return (
                      <option key={ex.id} value={ex.id}>
                        {ex.titleAr}
                        {otherCourse}
                      </option>
                    );
                  })}
                </select>
              </label>

              <div className="space-y-1.5 text-xs text-slate-300">
                <span>حالة الجلسة</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditSessionIsOpen(true)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      editSessionIsOpen
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                        : "border-slate-700 bg-[#0b1116] text-slate-400 hover:text-white"
                    }`}
                  >
                    مفتوحة لاستقبال الحضور
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditSessionIsOpen(false)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      !editSessionIsOpen
                        ? "border-rose-500/60 bg-rose-500/15 text-rose-200"
                        : "border-slate-700 bg-[#0b1116] text-slate-400 hover:text-white"
                    }`}
                  >
                    مغلقة
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-300">
                <span>صلاحية رمز الحضور</span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      { key: "keep", label: "إبقاء الحالية" },
                      { key: "duration", label: "مدة (دقائق)" },
                      { key: "datetime", label: "وقت انتهاء" },
                      { key: "never", label: "دون انتهاء" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setEditSessionScheduleMode(opt.key)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                        editSessionScheduleMode === opt.key
                          ? "border-emerald-500 bg-emerald-600 text-white"
                          : "border-slate-700 bg-[#0b1116] text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {editSessionScheduleMode === "keep" ? (
                  <p className="text-[11px] text-slate-400">
                    {new Date(editSession.expiresAt).getUTCFullYear() >= 2099
                      ? "الصلاحية الحالية: دون انتهاء صلاحية."
                      : `الصلاحية الحالية حتى: ${new Date(editSession.expiresAt).toLocaleString("en-GB", {
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          hourCycle: "h23",
                        })}`}
                  </p>
                ) : editSessionScheduleMode === "duration" ? (
                  <div className="space-y-1.5">
                    <input
                      type="number"
                      min={2}
                      max={1440}
                      value={editSessionDurationMinutes === 0 ? "" : editSessionDurationMinutes}
                      onChange={(e) =>
                        setEditSessionDurationMinutes(e.target.value === "" ? 0 : Number(e.target.value))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400 tabular-nums"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[15, 25, 45, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setEditSessionDurationMinutes(m)}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] transition-colors ${
                            editSessionDurationMinutes === m
                              ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                              : "border-slate-700 text-slate-400 hover:border-slate-500"
                          }`}
                        >
                          {m} د
                        </button>
                      ))}
                    </div>
                  </div>
                ) : editSessionScheduleMode === "datetime" ? (
                  <input
                    type="datetime-local"
                    required
                    value={editSessionScheduledEndAt}
                    onChange={(e) => setEditSessionScheduledEndAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-[#0b1116] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark] tabular-nums"
                  />
                ) : (
                  <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                    ستبقى الجلسة دون انتهاء تلقائي حتى تُغلق يدويًا.
                  </p>
                )}
              </div>

              {editSessionError ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  {editSessionError}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = editSession.id;
                    closeEditModal();
                    void loadRoster(targetId);
                  }}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                >
                  فتح الاختبار والتفريغ في الاستوديو
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={editSessionSaving}
                    onClick={closeEditModal}
                    className="rounded-xl border border-slate-700 bg-[#0b1116] px-4 py-2 text-xs font-semibold text-slate-300 hover:border-slate-500"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={editSessionSaving}
                    className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    {editSessionSaving ? "جاري الحفظ..." : "حفظ التعديلات"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : null}

        <section className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <h2 className="text-lg font-semibold text-white">الجلسات الأخيرة</h2>
            {sessions.length === 0 ? (
              <p className="text-sm text-slate-400">لا توجد جلسات حضور مسجلة بعد.</p>
            ) : (
              sessions.map((s) => {
                const noExpiry = new Date(s.expiresAt).getUTCFullYear() >= 2099;
                const expired = !noExpiry && nowMs > 0 && new Date(s.expiresAt).getTime() <= nowMs;
                return (
                  <div
                    key={s.id}
                    className="rounded-xl border border-slate-800 bg-[#0b1116] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-white">{s.title}</div>
                      <div className="text-xs text-slate-400">
                        الدورة: {s.course.titleAr} • الحضور: {s._count.records}
                        {s.standaloneExamId ? (
                          <span className="mr-2 inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            اختبار مرتبط
                          </span>
                        ) : null} •{" "}
                        {noExpiry ? (
                          <>
                            {s.isOpen ? "مفتوحة" : "مغلقة"} •{" "}
                            <span className="text-emerald-300">دون انتهاء صلاحية</span>
                          </>
                        ) : (
                          <>
                            {s.isOpen && !expired ? "مفتوحة" : "مغلقة/منتهية"} • ينتهي:{" "}
                            <span dir="ltr" className="font-mono text-slate-300">
                              {new Date(s.expiresAt).toLocaleString("en-GB", {
                                year: "numeric",
                                month: "2-digit",
                                day: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                                hourCycle: "h23",
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => openShareModal(s)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        مشاركة الجلسة
                      </button>
                      <button
                        type="button"
                        onClick={() => void loadRoster(s.id)}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 hover:border-emerald-400"
                      >
                        عرض الكشف والنشاط
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800/60 px-3 py-1.5 font-semibold text-slate-100 hover:border-emerald-400 hover:text-emerald-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, "rotate")}
                        className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-amber-300 hover:bg-amber-500/10"
                      >
                        تدوير الرمز
                      </button>
                      {!noExpiry ? (
                        <button
                          type="button"
                          onClick={() => void handleAction(s.id, "extend")}
                          className="rounded-lg border border-sky-500/40 px-3 py-1.5 text-sky-300 hover:bg-sky-500/10"
                        >
                          +15 دقيقة
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, s.isOpen ? "close" : "open")}
                        className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-rose-300 hover:bg-rose-500/10"
                      >
                        {s.isOpen ? "إغلاق" : "فتح"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(s.id, s.title)}
                        className="rounded-lg border border-red-600/50 bg-red-950/30 px-3 py-1.5 text-red-300 hover:bg-red-900/40"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#111922] p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold text-white">كشف الحضور ونشاط الطلاب</h2>{selectedId ? (<a href={`/admin/attendance/${selectedId}/report`} className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500">فتح كشف الحضور الكامل</a>) : null}</div>
            {!selectedId ? (
              <p className="text-sm text-slate-400">اختر جلسة لعرض الطلاب الموثّقين.</p>
            ) : records.length === 0 ? (
              <p className="text-sm text-slate-400">لم يوثّق أي طالب حضوره في هذه الجلسة بعد.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {records.map((r) => (
                  <li key={r.id} className="rounded-lg border border-slate-800 bg-[#0b1116] p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-white">
                        {r.student.fullName ?? r.student.email ?? r.student.id}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        طالب حضوري موثّق ({r.student.attendanceVerifiedCount})
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      <bdi dir="ltr">{new Date(r.verifiedAt).toLocaleString("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</bdi> • طريقة التحقق: {r.method}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        
                <AttendanceExamStudio
          courseId={courseId}
          sessionId={selectedId}
          transcriptText={transcriptText}
          sessionTitle={selectedSession?.title}
          initialExamId={examId}
          defaultCourseName={courseSeries}
          defaultCouncilNumber={effectiveSessionNumber}
          sessionsList={allSessionRefs}
          onTranscriptChange={setTranscriptText}
          onSaveTranscript={handleSaveTranscript}
          onExamCreated={async (createdId: string, msg: string) => {
            setExamId(createdId);
            setMessage(msg);
            if (selectedId && createdId) {
              await fetch(`/api/admin/attendance/sessions/${selectedId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "save_transcript",
                  transcriptText,
                  standaloneExamId: createdId,
                }),
              });
              await loadSessions();
            }
          }}
        />
      </div>
    </main>
  );
}
