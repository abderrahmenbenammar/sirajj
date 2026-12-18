import { generateObject, zodSchema } from "ai";
import { createGoogle } from "@ai-sdk/google";
import { z } from "zod";

export type TranslationContext =
  | "category_name"
  | "course_title"
  | "course_description"
  | "course_curriculum"
  | "instructor_name"
  | "lesson_title"
  | "library_title"
  | "library_description"
  | "exam_title"
  | "exam_question"
  | "exam_option"
  | "faq_question"
  | "faq_answer"
  | "general";

export interface TranslationItem {
  key: string;
  text: string;
  context?: TranslationContext;
}

export interface BatchTranslationResult {
  translations: Record<string, string>;
  translatedKeys: string[];
  skippedKeys: string[];
  failedKeys: string[];
  usedModel: string | null;
}

const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const ATTEMPT_TIMEOUT_MS = 22_000;
const CHUNK_SIZE = 25;

const batchOutputSchema = z.object({
  translations: z.array(
    z.object({
      key: z.string(),
      textEn: z.string(),
    }),
  ),
});

const SYSTEM_PROMPT = `You are a senior Islamic studies translator and editor specializing in translating classical and contemporary Sunni Islamic educational content from Arabic to clear, accurate, idiomatic English for the "Siraj" educational platform.

Core rules:
1. Return one entry in "translations" for every input item, preserving its exact "key".
2. Output ONLY the clean English translation inside "textEn" — never add notes, explanations, markdown fences, surrounding quotes, or prefixes like "Translation:".
3. Preserve Western digits (0-9), URLs, email addresses, punctuation intent, and line breaks.
4. Keep "Allah" as "Allah" (never replace with "God" in doctrinal/creedal statements).
5. Honorifics: render صلى الله عليه وسلم / ﷺ consistently as "ﷺ", رحمه الله as "(may Allah have mercy on him)", رضي الله عنه as "(may Allah be pleased with him)", رضي الله عنها as "(may Allah be pleased with her)", رضي الله عنهم as "(may Allah be pleased with them)".
6. Standard Shar'i terminology (apply strictly and consistently):
   - التوحيد: Tawhid (ربوبية: Tawhid al-Rububiyyah / Lordship; ألوهية: Tawhid al-Uluhiyyah / Worship; أسماء وصفات: Tawhid al-Asma' wa al-Sifat / Divine Names and Attributes)
   - الشرك (الأكبر / الأصغر): Shirk (major shirk / minor shirk)
   - الكفر (الأكبر / الأصغر): Kufr (major disbelief / minor disbelief)
   - النفاق (الاعتقادي / العملي): Nifaq (hypocrisy in belief / hypocrisy in action)
   - الردة: apostasy (Riddah) | التكفير: Takfir
   - البدعة: Bid'ah (religious innovation) | السنة: the Sunnah
   - العقيدة: Aqidah (creed) | المنهج: Manhaj (methodology)
   - أهل السنة والجماعة: Ahl al-Sunnah wa al-Jama'ah
   - السلف الصالح: the righteous predecessors (al-Salaf al-Salih)
   - الولاء والبراء: Al-Wala' wa al-Bara' (loyalty and disavowal for Allah's sake)
   - الاستغاثة: Istighathah (seeking rescue) | الاستعانة: Isti'anah (seeking aid) | التوسل: Tawassul | الشفاعة: Shafa'ah (intercession)
   - الفقه: Fiqh | أصول الفقه: Usul al-Fiqh
   - الواجب / الفرض: obligatory | المستحب / المندوب: recommended | المباح: permissible | المكروه: disliked | الحرام: prohibited
   - الطهارة: purification (Taharah) | الوضوء: ablution (Wudu) | التيمم: dry ablution (Tayammum) | الغسل: ritual bath (Ghusl)
   - الزكاة: Zakah | الصدقة: charity (Sadaqah) | الصيام: fasting | الحج: Hajj | العمرة: Umrah
   - الدليل: evidence | الإجماع: scholarly consensus (Ijma') | القياس: analogical reasoning (Qiyas) | الاجتهاد: Ijtihad | التقليد: Taqlid
   - الإسناد / السند: chain of transmission (Isnad) | المتن: text (Matn)
   - حديث صحيح: authentic (Sahih) hadith | حسن: sound/good (Hasan) | ضعيف: weak (Da'if) | موضوع: fabricated (Mawdu') | متواتر: Mutawatir | آحاد: Ahad
   - النحو: Arabic grammar (Nahw) | الصرف: morphology (Sarf) | البلاغة: rhetoric (Balaghah)
   - شرح: Commentary/Explanation of | منظومة: poem | حاشية: gloss
   - Classical sects: Jahmiyyah, Mu'tazilah, Ash'ariyyah, Maturidiyyah, Khawarij, Murji'ah, Qadariyyah, Jabriyyah, Rafidah.
7. Canonical book titles (keep faithful scholarly title/transliteration):
   - نواقض الإسلام: The Nullifiers of Islam (Nawaqid al-Islam)
   - الأصول الثلاثة / ثلاثة الأصول: The Three Fundamental Principles (Al-Usul al-Thalathah)
   - القواعد الأربع: The Four Principles (Al-Qawa'id al-Arba')
   - العقيدة الواسطية: Al-Aqidah al-Wasitiyyah
   - كتاب التوحيد: Kitab al-Tawhid
   - الأربعون النووية: Al-Nawawi's Forty Hadith
   - عمدة الأحكام: Umdat al-Ahkam
   - الآجرومية: Al-Ajurrumiyyah
8. Proper names: transliterate scholars accurately (e.g., Ibn Taymiyyah, Ibn al-Qayyim, Muhammad ibn Abd al-Wahhab, Ibn Kathir, Al-Bukhari, Muslim, Ahmad ibn Hanbal, Abu Hanifah, Malik, Al-Shafi'i, Ibn Baz, Ibn Uthaymin, Al-Albani, Salih al-Fawzan). For "instructor_name", keep it concise and clean (preserve titles like Sheikh / Dr. if present).
9. Qur'anic verses & Prophetic hadiths: translate accurately and faithfully in dignified mainstream Sunni scholarly English (comparable to Sahih International).
10. Exam questions and options ("exam_question", "exam_option"):
    - CRITICAL: Preserve exact logical modifiers and negations (e.g., "NOT", "EXCEPT", "only", "all of the following").
    - Keep multiple-choice options concise, grammatically parallel, and faithful to the Arabic wording — NEVER add parenthetical hints or clarifications that could reveal which option is correct.
11. Short UI fields ("category_name", "course_title", "lesson_title", "library_title", "exam_title"): keep concise and natural without bloat or unnecessary parenthetical transliterations unless canonical (like book titles).`;

export function toWesternDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

export function hasHeavyArabic(text: string): boolean {
  const arMatches = text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) ?? [];
  if (arMatches.length === 0) return false;
  const latMatches = text.match(/[A-Za-z]/g) ?? [];
  if (latMatches.length === 0) return true;
  return arMatches.length / (arMatches.length + latMatches.length) >= 0.3;
}

export function needsEnglishTranslation(
  arText: string | null | undefined,
  enText?: string | null,
): boolean {
  const ar = (arText ?? "").trim();
  if (!ar) return false;
  const en = (enText ?? "").trim();
  if (!en) return true;
  if (en === ar) return hasHeavyArabic(ar);
  return hasHeavyArabic(en);
}

function getModelChain(): string[] {
  const override = (process.env.TRANSLATE_MODEL_CHAIN ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return override.length > 0 ? override : DEFAULT_MODELS;
}

function cleanOutput(text: string): string {
  return toWesternDigits(
    text
      .trim()
      .replace(/^```[\w-]*\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim(),
  );
}

async function translateChunk(
  items: { key: string; text: string; context: TranslationContext }[],
  apiKey: string,
  modelChain: string[],
): Promise<{ map: Map<string, string>; model: string | null }> {
  const googleProvider = createGoogle({ apiKey });
  const payload = JSON.stringify(
    items.map((item) => ({
      key: item.key,
      context: item.context,
      textAr: item.text,
    })),
    null,
    2,
  );

  let lastError: unknown = null;
  for (const modelName of modelChain) {
    try {
      const generated = await generateObject({
        model: googleProvider(modelName),
        schema: zodSchema(batchOutputSchema),
        system: SYSTEM_PROMPT,
        prompt: `Translate the following Arabic items into accurate English according to each item's "context". Return the exact matching "key" for every item.\n\n${payload}`,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });

      const map = new Map<string, string>();
      for (const entry of generated.object.translations) {
        const cleaned = cleanOutput(entry.textEn);
        if (cleaned) map.set(entry.key, cleaned);
      }

      if (map.size > 0) {
        return { map, model: modelName };
      }
      lastError = new Error("Empty translation output");
    } catch (error) {
      lastError = error;
      console.error("TRANSLATE_AR_EN_ERROR:", { modelName, error });
    }
  }

  console.error("TRANSLATE_AR_EN_ALL_MODELS_FAILED:", {
    count: items.length,
    error: lastError instanceof Error ? lastError.message : String(lastError),
  });
  return { map: new Map(), model: null };
}

export async function translateBatchStrictArToEn(
  items: TranslationItem[],
): Promise<BatchTranslationResult> {
  const translations: Record<string, string> = {};
  const translatedKeys: string[] = [];
  const skippedKeys: string[] = [];
  const failedKeys: string[] = [];

  if (items.length === 0) {
    return { translations, translatedKeys, skippedKeys, failedKeys, usedModel: null };
  }

  // Deduplicate identical (context, text) pairs to save latency & guarantee consistency.
  const dedupMap = new Map<string, { repKey: string; text: string; context: TranslationContext; keys: string[] }>();

  for (const item of items) {
    const trimmed = item.text.trim();
    if (!trimmed) {
      translations[item.key] = "";
      skippedKeys.push(item.key);
      continue;
    }
    if (!hasHeavyArabic(trimmed)) {
      translations[item.key] = toWesternDigits(trimmed);
      skippedKeys.push(item.key);
      continue;
    }
    const context = item.context ?? "general";
    const sig = `${context}::${trimmed}`;
    const existing = dedupMap.get(sig);
    if (existing) {
      existing.keys.push(item.key);
    } else {
      dedupMap.set(sig, { repKey: item.key, text: trimmed, context, keys: [item.key] });
    }
  }

  const uniqueItems = [...dedupMap.values()];
  if (uniqueItems.length === 0) {
    return { translations, translatedKeys, skippedKeys, failedKeys, usedModel: null };
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    console.error("TRANSLATE_AR_EN_CONFIG_ERROR: missing GEMINI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY");
    for (const group of uniqueItems) {
      for (const k of group.keys) {
        translations[k] = toWesternDigits(group.text);
        failedKeys.push(k);
      }
    }
    return { translations, translatedKeys, skippedKeys, failedKeys, usedModel: null };
  }

  const modelChain = getModelChain();
  let usedModel: string | null = null;

  for (let i = 0; i < uniqueItems.length; i += CHUNK_SIZE) {
    const chunk = uniqueItems.slice(i, i + CHUNK_SIZE);
    const result = await translateChunk(
      chunk.map((group) => ({ key: group.repKey, text: group.text, context: group.context })),
      apiKey,
      modelChain,
    );
    if (result.model) usedModel = result.model;

    for (const group of chunk) {
      const translated = result.map.get(group.repKey);
      if (translated) {
        for (const k of group.keys) {
          translations[k] = translated;
          translatedKeys.push(k);
        }
      } else {
        for (const k of group.keys) {
          translations[k] = toWesternDigits(group.text);
          failedKeys.push(k);
        }
      }
    }
  }

  return { translations, translatedKeys, skippedKeys, failedKeys, usedModel };
}

export async function translateBatchArToEn(
  items: TranslationItem[],
): Promise<Record<string, string>> {
  const { translations } = await translateBatchStrictArToEn(items);
  return translations;
}

export async function translateOneArToEn(
  text: string,
  context: TranslationContext = "general",
): Promise<string> {
  const result = await translateBatchArToEn([{ key: "single", text, context }]);
  return result.single ?? toWesternDigits(text.trim());
}