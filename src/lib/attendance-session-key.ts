export interface AttendanceIdentity {
  courseKey: string;
  councilNumber: string;
}

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicText(input: string): string {
  return normalizeArabicDigits(input)
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isDateSegment(seg: string): boolean {
  return (
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(seg) ||
    /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(seg)
  );
}

function parseCouncilNumberSegment(seg: string): string | null {
  const match = seg.match(/^(?:المجلس|مجلس|الجلسه|جلسه)\s*(?:رقم\s*)?(\d+)$/);
  if (!match) return null;
  return match[1].replace(/^0+(?=\d)/, "");
}

export function extractAttendanceIdentity(rawTitle: string): AttendanceIdentity {
  const cleaned = normalizeArabicText(rawTitle);
  if (!cleaned) return { courseKey: "", councilNumber: "" };

  const segments = cleaned
    .split(/\s*[—–|]\s*|\s+-\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !isDateSegment(s));

  let councilNumber = "";
  const nameParts: string[] = [];

  for (const seg of segments) {
    const num = parseCouncilNumberSegment(seg);
    if (num !== null && !councilNumber) {
      councilNumber = num;
      continue;
    }
    nameParts.push(seg);
  }

  let courseKey = nameParts.join(" ").replace(/\s+/g, " ").trim();

  if (!councilNumber && courseKey) {
    const inlineMatch = courseKey.match(
      /^(.*?)\s*(?:المجلس|مجلس|الجلسه|جلسه)\s*(?:رقم\s*)?(\d+)$/
    );
    if (inlineMatch) {
      courseKey = inlineMatch[1].trim();
      councilNumber = inlineMatch[2].replace(/^0+(?=\d)/, "");
    }
  }

  return { courseKey, councilNumber };
}

export function buildAttendanceIdentityKey(rawTitle: string): string {
  const { courseKey, councilNumber } = extractAttendanceIdentity(rawTitle);
  if (!courseKey && !councilNumber) return "";
  return `${courseKey}::${councilNumber}`;
}

export function findDuplicateAttendanceSession<T extends { id?: string; title: string }>(
  sessions: readonly T[],
  candidateTitle: string,
  excludeId?: string
): T | null {
  const targetKey = buildAttendanceIdentityKey(candidateTitle);
  if (!targetKey) return null;
  return (
    sessions.find(
      (s) =>
        (!excludeId || s.id !== excludeId) &&
        buildAttendanceIdentityKey(s.title) === targetKey
    ) ?? null
  );
}

export function extractDisplayCourseName(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";

  const segments = cleaned
    .split(/\s*[—–|]\s*|\s+-\s+/)
    .map((s) => s.trim())
    .filter((s) => {
      if (!s) return false;
      const norm = normalizeArabicDigits(s);
      if (isDateSegment(norm)) return false;
      const normWord = normalizeArabicText(s);
      if (parseCouncilNumberSegment(normWord) !== null) return false;
      return true;
    });

  let name = segments.join(" — ").replace(/\s+/g, " ").trim();
  if (name) {
    const inlineMatch = name.match(
      /^(.*?)\s*(?:المجلس|مجلس|الجلسة|الجلسه|جلسة|جلسه)\s*(?:رقم\s*)?[\d\u0660-\u0669\u06F0-\u06F9]+$/
    );
    if (inlineMatch && inlineMatch[1].trim()) {
      name = inlineMatch[1].trim();
    }
  }
  return name;
}
