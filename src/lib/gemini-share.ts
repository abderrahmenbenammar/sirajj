const ALLOWED_HOSTS = new Set(["share.gemini.google", "gemini.google.com"]);
const SHARE_PATH_RE = /^\/share\/([A-Za-z0-9_-]{6,120})(?:\/|$)/;
const MAX_REDIRECTS = 3;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 50_000;

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export class GeminiShareError extends Error {
  code: "INVALID_URL" | "FETCH_FAILED" | "EMPTY_CONTENT";
  constructor(code: "INVALID_URL" | "FETCH_FAILED" | "EMPTY_CONTENT", message: string) {
    super(message);
    this.name = "GeminiShareError";
    this.code = code;
  }
}

export function validateGeminiShareUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new GeminiShareError("INVALID_URL", "الرابط غير صالح. استخدم رابط مشاركة يبدأ بـ https://share.gemini.google أو https://gemini.google.com/share/");
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(host)) {
    throw new GeminiShareError("INVALID_URL", "يُسمح فقط بروابط مشاركة Gemini الرسمية (share.gemini.google أو gemini.google.com).");
  }
  if (parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) {
    throw new GeminiShareError("INVALID_URL", "الرابط غير مدعوم.");
  }
  return parsed;
}

export async function resolveGeminiShareId(rawUrl: string): Promise<{ shareId: string; canonicalUrl: string }> {
  let current = validateGeminiShareUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (current.hostname.toLowerCase() === "gemini.google.com") {
      const match = current.pathname.match(SHARE_PATH_RE);
      if (match) {
        const shareId = match[1];
        return { shareId, canonicalUrl: `https://gemini.google.com/share/${shareId}` };
      }
    }

    if (hop === MAX_REDIRECTS) break;

    let res: Response;
    try {
      res = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": BROWSER_UA,
          "Accept-Language": "ar,en;q=0.9",
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GeminiShareError("FETCH_FAILED", "تعذر الاتصال برابط Gemini. جرّب لصق نص الاختبار مباشرة في التبويب الثاني.");
    }

    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = validateGeminiShareUrl(new URL(location, current).toString());
      continue;
    }

    throw new GeminiShareError("INVALID_URL", "تعذر استخراج معرّف المحادثة من هذا الرابط. تأكد أنه رابط مشاركة عام من Gemini.");
  }

  throw new GeminiShareError("INVALID_URL", "الرابط لا يشير إلى محادثة مشاركة صالحة في Gemini.");
}

function isMetadataToken(value: string): boolean {
  const s = value.trim();
  if (s.length < 3) return true;
  if (/^(c|r|rc)_[a-f0-9]+$/i.test(s)) return true;
  if (/^[a-z]{2}(-[A-Z]{2})?$/.test(s)) return true;
  if (/^https?:\/\/\S+$/i.test(s)) return true;
  if (/^(image|audio|video|text|application)\/\S+$/i.test(s)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(s)) return true;
  if (/^[A-Za-z0-9+/=_-]{36,}$/.test(s) && !s.includes(" ")) return true;
  return false;
}

function hasQuizHint(text: string): boolean {
  return (
    /[\u061F?]/.test(text) ||
    /(?:صح\s*و\s*خطأ|صواب\s*و\s*خطأ|الإجابة\s*الصحيحة|الجواب|السؤال|الخيارات|"questions"|"options")/i.test(text)
  );
}

function collectStrings(node: unknown, out: string[], depth: number): void {
  if (depth > 40 || node === null || node === undefined) return;
  if (typeof node === "string") {
    const trimmed = node.trim();
    if (!isMetadataToken(trimmed)) out.push(trimmed);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out, depth + 1);
  }
}

function collectCandidateReplies(node: unknown, out: string[], depth: number): void {
  if (depth > 40 || !Array.isArray(node)) return;
  // In BardChatUi ujx1Bf payloads, model candidates appear as ["rc_...", [markdownText, ...], ...]
  if (
    node.length >= 2 &&
    typeof node[0] === "string" &&
    /^rc_[a-z0-9]+$/i.test(node[0]) &&
    Array.isArray(node[1])
  ) {
    for (const entry of node[1]) {
      if (typeof entry === "string" && entry.trim().length >= 8 && !isMetadataToken(entry)) {
        out.push(entry.trim());
      } else if (Array.isArray(entry)) {
        collectStrings(entry, out, depth + 1);
      }
    }
    return;
  }
  for (const item of node) {
    collectCandidateReplies(item, out, depth + 1);
  }
}

function dedupeAndJoin(chunks: string[]): string {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of chunks) {
    const clean = raw.replace(/\r\n/g, "\n").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unique.push(clean);
  }
  return unique.join("\n\n").slice(0, MAX_TRANSCRIPT_CHARS);
}

export function extractGeminiShareText(rpcBody: string): string {
  const normalized = rpcBody.replace(/^\)\]\}'\s*/, "");
  const payloads: unknown[] = [];

  for (const line of normalized.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("[") || !trimmed.includes("ujx1Bf")) continue;
    try {
      const outer = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(outer)) continue;
      for (const row of outer) {
        if (
          Array.isArray(row) &&
          row[0] === "wrb.fr" &&
          row[1] === "ujx1Bf" &&
          typeof row[2] === "string"
        ) {
          payloads.push(JSON.parse(row[2]) as unknown);
        }
      }
    } catch {
      // Ignore malformed non-payload lines in chunked batchexecute output
    }
  }

  if (payloads.length === 0) return "";

  const candidateChunks: string[] = [];
  for (const payload of payloads) {
    collectCandidateReplies(payload, candidateChunks, 0);
  }
  const candidateText = dedupeAndJoin(candidateChunks);
  if (candidateText.length >= 150 && hasQuizHint(candidateText)) {
    return candidateText;
  }

  const allChunks: string[] = [];
  for (const payload of payloads) {
    collectStrings(payload, allChunks, 0);
  }
  const filtered = allChunks.filter(
    (s) =>
      s.length >= 12 &&
      (/[\u0600-\u06FF]/.test(s) || hasQuizHint(s) || s.includes("\n") || s.includes("{"))
  );
  const fullText = dedupeAndJoin(filtered);
  return fullText.length >= candidateText.length ? fullText : candidateText;
}

export async function fetchGeminiShareTranscript(rawUrl: string): Promise<{ shareId: string; text: string }> {
  const { shareId, canonicalUrl } = await resolveGeminiShareId(rawUrl);
  const fReq = JSON.stringify([[["ujx1Bf", JSON.stringify([null, shareId, [4]]), null, "generic"]]]);

  let res: Response;
  try {
    res = await fetch("https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=ujx1Bf&rt=c", {
      method: "POST",
      headers: {
        "User-Agent": BROWSER_UA,
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Origin: "https://gemini.google.com",
        Referer: canonicalUrl,
        "Accept-Language": "ar,en;q=0.9",
      },
      body: new URLSearchParams({ "f.req": fReq }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GeminiShareError("FETCH_FAILED", "انتهت مهلة جلب محادثة Gemini. جرّب لصق نص الاختبار مباشرة.");
  }

  if (!res.ok) {
    throw new GeminiShareError("FETCH_FAILED", `تعذر قراءة رابط Gemini (HTTP ${res.status}). تأكد أن الرابط عام أو الصق النص مباشرة.`);
  }

  const rpcBody = await res.text();
  if (rpcBody.length > MAX_RESPONSE_BYTES) {
    throw new GeminiShareError("FETCH_FAILED", "المحادثة كبيرة جدًا للجلب التلقائي. الصق قسم الاختبار فقط في تبويب اللصق.");
  }

  const text = extractGeminiShareText(rpcBody);
  if (text.trim().length < 20) {
    throw new GeminiShareError(
      "EMPTY_CONTENT",
      "لم يُعثر على نص اختبار واضح داخل الرابط (ربما المحادثة خاصة أو بطاقة تفاعلية). انسخ الأسئلة والصقها في تبويب اللصق المباشر."
    );
  }

  return { shareId, text };
}