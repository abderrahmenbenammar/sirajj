"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, CalendarClock, Send, Trash2, Pause, Play, Loader2, Users, Repeat } from "lucide-react";

interface ScheduledItem {
  id: string;
  title: string;
  message: string;
  link: string | null;
  targetAudience: string;
  recurrence: string;
  scheduledFor: string;
  dayOfWeek: number | null;
  timeOfDay: string | null;
  status: string;
  lastSentAt: string | null;
  sentCount: number;
}

const WEEK_DAYS = [
  { value: 6, label: "السبت" },
  { value: 0, label: "الأحد" },
  { value: 1, label: "الإثنين" },
  { value: 2, label: "الثلاثاء" },
  { value: 3, label: "الأربعاء" },
  { value: 4, label: "الخميس" },
  { value: 5, label: "الجمعة" },
];

export default function AdminScheduledNotificationsPage() {
  const [items, setItems] = useState<ScheduledItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const [title, setTitle] = useState("تذكير بالحلقة الحضورية");
  const [message, setMessage] = useState("نذكّركم بموعد الحلقة الحضورية، نسأل الله لكم التوفيق والسداد.");
  const [link, setLink] = useState("/dashboard");
  const [targetAudience, setTargetAudience] = useState<"all" | "attendance">("attendance");
  const [recurrence, setRecurrence] = useState<"once" | "weekly">("once");
  const [scheduledFor, setScheduledFor] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState(6);
  const [timeOfDay, setTimeOfDay] = useState("18:00");

  const loadItems = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/scheduled-notifications", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setItems(data.items ?? []);
    } catch {
      setFeedback({ type: "error", text: "تعذر تحميل قائمة الإشعارات المجدولة." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/scheduled-notifications", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (active) setItems(data.items ?? []);
      })
      .catch(() => {
        if (active) setFeedback({ type: "error", text: "تعذر تحميل قائمة الإشعارات المجدولة." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/scheduled-notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          message,
          link,
          targetAudience,
          recurrence,
          scheduledFor,
          dayOfWeek,
          timeOfDay,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "failed");
      setFeedback({ type: "ok", text: "تمت جدولة الإشعار بنجاح." });
      await loadItems();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "تعذر جدولة الإشعار.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendNow = async (id: string) => {
    setFeedback(null);
    const res = await fetch(`/api/admin/scheduled-notifications/${id}/send-now`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setFeedback({ type: "ok", text: `تم الإرسال فورًا إلى ${data.recipientCount} مستخدم.` });
      await loadItems();
    } else {
      setFeedback({ type: "error", text: data.error || "تعذر الإرسال." });
    }
  };

  const handleTogglePause = async (item: ScheduledItem) => {
    const nextStatus = item.status === "paused" ? "pending" : "paused";
    const res = await fetch(`/api/admin/scheduled-notifications/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) await loadItems();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/admin/scheduled-notifications/${id}`, { method: "DELETE" });
    if (res.ok) await loadItems();
  };

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleString("ar-DZ", {
      timeZone: "Africa/Algiers",
      dateStyle: "medium",
      timeStyle: "short",
    });

  return (
    <div className="space-y-6 p-4 md:p-6" dir="rtl">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CalendarClock size={22} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">جدولة إشعارات الحلقات الحضورية</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            أرسل تذكيرًا لمرة واحدة أو متكررًا أسبوعيًا بتوقيت الجزائر (UTC+1).
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
              عنوان الإشعار
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
              الرابط عند النقر
            </label>
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="/dashboard"
              className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
              dir="ltr"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
            نص الإشعار
          </label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            required
            className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
              الفئة المستهدفة
            </label>
            <select
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value as "all" | "attendance")}
              className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            >
              <option value="attendance">طلاب الحلقة الحضورية فقط</option>
              <option value="all">جميع طلاب المنصة</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
              التكرار
            </label>
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as "once" | "weekly")}
              className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            >
              <option value="once">لمرة واحدة</option>
              <option value="weekly">متكرر أسبوعيًا</option>
            </select>
          </div>

          {recurrence === "once" ? (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
                التاريخ والوقت (الجزائر)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker?.();
                  } catch { /* fallback for browsers blocking showPicker */ }
                }}
                required
                className="w-full cursor-pointer rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 [color-scheme:light] dark:border-gray-700 dark:bg-gray-950 dark:text-white dark:[color-scheme:dark]"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
                  اليوم
                </label>
                <select
                  value={dayOfWeek}
                  onChange={(e) => setDayOfWeek(Number(e.target.value))}
                  className="w-full rounded-xl border border-gray-300 bg-white px-2.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-950"
                >
                  {WEEK_DAYS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200">
                  الوقت
                </label>
                <input
                  type="time"
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value)}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch { /* fallback for browsers blocking showPicker */ }
                  }}
                  required
                  className="w-full cursor-pointer rounded-xl border border-gray-300 bg-white px-2.5 py-2.5 text-sm text-gray-900 [color-scheme:light] dark:border-gray-700 dark:bg-gray-950 dark:text-white dark:[color-scheme:dark]"
                />
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {submitting ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />}
          حفظ وجدولة الإشعار
        </button>
      </form>

      <div className="space-y-3">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">الإشعارات المجدولة</h2>
        {loading ? (
          <p className="text-sm text-gray-500">جارٍ التحميل...</p>
        ) : items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">
            لا توجد إشعارات مجدولة بعد.
          </p>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 md:flex-row md:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900 dark:text-white">{item.title}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      item.status === "sent"
                        ? "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                        : item.status === "paused"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    }`}
                  >
                    {item.status === "sent" ? "تم الإرسال" : item.status === "paused" ? "متوقف" : "بانتظار الموعد"}
                  </span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-300">{item.message}</p>
                <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                  <span className="inline-flex items-center gap-1">
                    <Users size={13} />
                    {item.targetAudience === "attendance" ? "طلاب الحلقة الحضورية" : "جميع الطلاب"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Repeat size={13} />
                    {item.recurrence === "weekly" ? "أسبوعيًا" : "مرة واحدة"}
                  </span>
                  <span>الموعد القادم: {formatDate(item.scheduledFor)}</span>
                  <span>مرات الإرسال: {item.sentCount}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSendNow(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                >
                  <Send size={13} />
                  إرسال الآن
                </button>
                {item.status !== "sent" && (
                  <button
                    type="button"
                    onClick={() => void handleTogglePause(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                  >
                    {item.status === "paused" ? <Play size={13} /> : <Pause size={13} />}
                    {item.status === "paused" ? "استئناف" : "إيقاف"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDelete(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <Trash2 size={13} />
                  حذف
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}