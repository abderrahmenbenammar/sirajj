import { z } from "zod";
import { EXAM_SOURCE_MODE_VALUES, type ExamSourceMode } from "./ai-exam-generator";

export const MAX_TRANSCRIPT_SAVE_CHARS = 250_000;
export const MAX_FOCUS_SAVE_CHARS = 2_000;
export const MAX_SOURCE_FILES_PER_EXAM = 15;
export const MAX_SOURCE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_EXTRACTED_TEXT_CACHE_CHARS = 250_000;

export const ALLOWED_SOURCE_EXTENSIONS = [".txt", ".srt", ".vtt", ".md", ".pdf"] as const;
export const SOURCE_FILE_ACCEPT = ".txt,.srt,.vtt,.md,.pdf,text/plain,application/pdf";

export const STORAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/i;

export type SavedExamSourceFile = {
  id: string;
  fileName: string;
  fileUrl: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string | null;
  createdAt: string;
};

export type SavedExamSourcePayload = {
  examId: string;
  sourceMode: ExamSourceMode;
  transcriptText: string | null;
  focusInstructions: string | null;
  updatedAt: string | null;
  files: SavedExamSourceFile[];
};

export const incomingSourceFileSchema = z.object({
  fileName: z.string().trim().min(1, "اسم الملف مطلوب").max(255),
  storagePath: z.string().trim().regex(STORAGE_PATH_RE, "مسار الملف المخزّن غير صالح"),
  mimeType: z.string().trim().min(1).max(120).default("application/octet-stream"),
  sizeBytes: z.number().int().min(0).max(MAX_SOURCE_FILE_BYTES),
  extractedText: z.string().max(MAX_EXTRACTED_TEXT_CACHE_CHARS).nullable().optional(),
});

export type IncomingSourceFileMeta = z.infer<typeof incomingSourceFileSchema>;

export const saveExamSourceMetaSchema = z.object({
  sourceMode: z.enum(EXAM_SOURCE_MODE_VALUES).optional(),
  transcriptText: z.string().max(MAX_TRANSCRIPT_SAVE_CHARS, "النص المفرغ طويل جدًا").nullable().optional(),
  focusInstructions: z.string().max(MAX_FOCUS_SAVE_CHARS, "ملاحظات التركيز طويلة جدًا").nullable().optional(),
});

export const saveExamSourceBundleSchema = saveExamSourceMetaSchema.extend({
  files: z.array(incomingSourceFileSchema).max(MAX_SOURCE_FILES_PER_EXAM).optional(),
});

export type SaveExamSourceBundle = z.infer<typeof saveExamSourceBundleSchema>;

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot === -1) return "";
  return fileName.slice(dot).toLowerCase();
}

export function detectSourceUploadMime(fileName: string): "application/pdf" | "text/plain" | null {
  const ext = getFileExtension(fileName);
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".txt" || ext === ".srt" || ext === ".vtt" || ext === ".md") return "text/plain";
  return null;
}

export function isTextSourceFile(fileName: string, mimeType?: string | null): boolean {
  const ext = getFileExtension(fileName);
  if (ext === ".txt" || ext === ".srt" || ext === ".vtt" || ext === ".md") return true;
  return typeof mimeType === "string" && mimeType.startsWith("text/");
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}