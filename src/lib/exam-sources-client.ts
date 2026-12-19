import {
  ALLOWED_SOURCE_EXTENSIONS,
  MAX_EXTRACTED_TEXT_CACHE_CHARS,
  MAX_SOURCE_FILE_BYTES,
  detectSourceUploadMime,
  isTextSourceFile,
  type IncomingSourceFileMeta,
} from "./exam-sources";

interface PresignResponse {
  signedUrl?: string;
  path?: string;
  publicUrl?: string;
  error?: string;
}

export async function uploadExamSourceFile(file: File): Promise<IncomingSourceFileMeta> {
  const uploadMime = detectSourceUploadMime(file.name);
  if (!uploadMime) {
    throw new Error(
      `صيغة الملف غير مدعومة (${file.name}). الصيغ المدعومة: ${ALLOWED_SOURCE_EXTENSIONS.join(", ")}`
    );
  }
  if (file.size <= 0) {
    throw new Error(`الملف «${file.name}» فارغ.`);
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error(`حجم الملف «${file.name}» يتجاوز الحد المسموح (25 MB).`);
  }

  let presignRes: Response;
  try {
    presignRes = await fetch("/api/admin/upload/presigned", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        fileType: uploadMime,
        fileSize: file.size,
        kind: "document",
      }),
    });
  } catch {
    throw new Error(`تعذر الاتصال بالخادم لتجهيز رفع «${file.name}».`);
  }

  const presign = (await presignRes.json().catch(() => null)) as PresignResponse | null;
  if (!presignRes.ok || !presign?.signedUrl || !presign?.path) {
    throw new Error(presign?.error ?? `تعذر تجهيز رفع «${file.name}».`);
  }

  let uploadRes: Response;
  try {
    uploadRes = await fetch(presign.signedUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": uploadMime },
    });
  } catch {
    throw new Error(`تعذر الاتصال بالتخزين أثناء رفع «${file.name}».`);
  }
  if (!uploadRes.ok) {
    throw new Error(`فشل رفع «${file.name}» إلى التخزين (HTTP ${uploadRes.status}).`);
  }

  let extractedText: string | null = null;
  if (isTextSourceFile(file.name, uploadMime) && file.size <= 1024 * 1024) {
    try {
      const raw = (await file.text()).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
      if (raw) {
        extractedText = raw.slice(0, MAX_EXTRACTED_TEXT_CACHE_CHARS);
      }
    } catch {
      extractedText = null;
    }
  }

  const cleanStoragePath = presign.path.replace(/^\/+/, "");
  return {
    fileName: file.name.slice(0, 255),
    storagePath: cleanStoragePath,
    mimeType: uploadMime,
    sizeBytes: file.size,
    extractedText,
  };
}