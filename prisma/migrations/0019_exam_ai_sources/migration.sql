-- Prisma migration 0019_exam_ai_sources
-- Stores reusable AI transcripts, focus notes, and uploaded reference files per exam
-- in dedicated admin-only tables so student-facing exam queries never load them.

CREATE TABLE IF NOT EXISTS "exam_sources" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "exam_id" UUID NOT NULL,
  "source_mode" VARCHAR(20) NOT NULL DEFAULT 'text',
  "transcript_text" TEXT,
  "focus_instructions" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "exam_sources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "exam_sources_exam_id_fkey"
    FOREIGN KEY ("exam_id") REFERENCES "exams"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "exam_sources_exam_id_key" ON "exam_sources"("exam_id");

CREATE TABLE IF NOT EXISTS "exam_source_files" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "exam_id" UUID NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "file_url" TEXT NOT NULL,
  "storage_path" TEXT NOT NULL,
  "mime_type" VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
  "size_bytes" INTEGER NOT NULL DEFAULT 0,
  "extracted_text" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "exam_source_files_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "exam_source_files_exam_id_fkey"
    FOREIGN KEY ("exam_id") REFERENCES "exams"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_exam_source_files_exam_id" ON "exam_source_files"("exam_id");