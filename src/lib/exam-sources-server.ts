import type { Prisma } from "@prisma/client";
import { getStorageBucketUrl, getSupabaseAdmin, STORAGE_BUCKETS } from "./supabase-storage";
import {
  MAX_SOURCE_FILES_PER_EXAM,
  STORAGE_PATH_RE,
  type IncomingSourceFileMeta,
  type SaveExamSourceBundle,
  type SavedExamSourcePayload,
} from "./exam-sources";
import type { ExamSourceMode } from "./ai-exam-generator";

export class ExamSourceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function cleanNullableText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.replace(/\r\n/g, "\n").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanFileName(name: string): string {
  return name.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 255) || "source-file";
}

export async function attachExamSourceFilesTx(
  tx: Prisma.TransactionClient,
  examId: string,
  incomingFiles: IncomingSourceFileMeta[]
): Promise<number> {
  if (incomingFiles.length === 0) return 0;

  const existing = await tx.examSourceFile.findMany({
    where: { examId },
    select: { storagePath: true },
  });
  const existingPaths = new Set(existing.map((row) => row.storagePath));

  const uniqueNew: IncomingSourceFileMeta[] = [];
  for (const file of incomingFiles) {
    const cleanPath = file.storagePath.replace(/^\/+/, "");
    if (!STORAGE_PATH_RE.test(cleanPath)) {
      throw new ExamSourceError("مسار أحد الملفات المرفوعة غير صالح.", 400);
    }
    if (existingPaths.has(cleanPath)) continue;
    existingPaths.add(cleanPath);
    uniqueNew.push({ ...file, storagePath: cleanPath });
  }

  if (uniqueNew.length === 0) return 0;
  if (existing.length + uniqueNew.length > MAX_SOURCE_FILES_PER_EXAM) {
    throw new ExamSourceError(
      `الحد الأقصى لعدد الملفات المرفقة بكل اختبار هو ${MAX_SOURCE_FILES_PER_EXAM} ملفًا.`,
      400
    );
  }

  await tx.examSourceFile.createMany({
    data: uniqueNew.map((file) => ({
      examId,
      fileName: cleanFileName(file.fileName),
      fileUrl: getStorageBucketUrl(STORAGE_BUCKETS.documents, file.storagePath),
      storagePath: file.storagePath,
      mimeType: file.mimeType.slice(0, 120),
      sizeBytes: file.sizeBytes,
      extractedText:
        typeof file.extractedText === "string" && file.extractedText.trim()
          ? file.extractedText.replace(/\r\n/g, "\n").trim()
          : null,
    })),
  });

  return uniqueNew.length;
}

export async function saveExamSourceBundleTx(
  tx: Prisma.TransactionClient,
  examId: string,
  bundle: SaveExamSourceBundle
): Promise<void> {
  const transcriptText = cleanNullableText(bundle.transcriptText);
  const focusInstructions = cleanNullableText(bundle.focusInstructions);
  const hasMetaUpdate =
    bundle.sourceMode !== undefined ||
    transcriptText !== undefined ||
    focusInstructions !== undefined;

  if (hasMetaUpdate) {
    const updateData: Prisma.ExamSourceUpdateInput = {};
    if (bundle.sourceMode !== undefined) updateData.sourceMode = bundle.sourceMode;
    if (transcriptText !== undefined) updateData.transcriptText = transcriptText;
    if (focusInstructions !== undefined) updateData.focusInstructions = focusInstructions;

    await tx.examSource.upsert({
      where: { examId },
      create: {
        examId,
        sourceMode: bundle.sourceMode ?? "text",
        transcriptText: transcriptText ?? null,
        focusInstructions: focusInstructions ?? null,
      },
      update: updateData,
    });
  }

  if (bundle.files && bundle.files.length > 0) {
    await attachExamSourceFilesTx(tx, examId, bundle.files);
  }
}

export async function loadExamSourcesPayload(
  prismaClient: { examSource: Prisma.TransactionClient["examSource"]; examSourceFile: Prisma.TransactionClient["examSourceFile"] },
  examId: string
): Promise<SavedExamSourcePayload> {
  const [source, files] = await Promise.all([
    prismaClient.examSource.findUnique({
      where: { examId },
      select: {
        sourceMode: true,
        transcriptText: true,
        focusInstructions: true,
        updatedAt: true,
      },
    }),
    prismaClient.examSourceFile.findMany({
      where: { examId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fileName: true,
        fileUrl: true,
        storagePath: true,
        mimeType: true,
        sizeBytes: true,
        extractedText: true,
        createdAt: true,
      },
    }),
  ]);

  const rawMode = source?.sourceMode ?? "text";
  const sourceMode: ExamSourceMode =
    rawMode === "text" || rawMode === "subtitle" || rawMode === "topic" ? rawMode : "text";

  return {
    examId,
    sourceMode,
    transcriptText: source?.transcriptText ?? null,
    focusInstructions: source?.focusInstructions ?? null,
    updatedAt: source?.updatedAt ? source.updatedAt.toISOString() : null,
    files: files.map((file) => ({
      ...file,
      createdAt: file.createdAt.toISOString(),
    })),
  };
}

export async function removeExamSourceStorageFiles(storagePaths: string[]): Promise<void> {
  const safePaths = storagePaths
    .map((p) => p.replace(/^\/+/, ""))
    .filter((p) => STORAGE_PATH_RE.test(p));
  if (safePaths.length === 0) return;
  try {
    const { error } = await getSupabaseAdmin().storage
      .from(STORAGE_BUCKETS.documents)
      .remove(safePaths);
    if (error) {
      console.error("[exam-sources] storage remove failed", error.message);
    }
  } catch (error) {
    console.error("[exam-sources] storage remove error", error);
  }
}