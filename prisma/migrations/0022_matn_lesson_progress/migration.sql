CREATE TABLE IF NOT EXISTS "matn_lesson_progress" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "matn_id" TEXT NOT NULL,
  "lesson_index" INTEGER NOT NULL,
  "best_score" INTEGER NOT NULL DEFAULT 0,
  "last_score" INTEGER NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "is_completed" BOOLEAN NOT NULL DEFAULT false,
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "matn_lesson_progress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "matn_lesson_progress_user_matn_lesson_key" UNIQUE ("user_id", "matn_id", "lesson_index"),
  CONSTRAINT "matn_lesson_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "matn_lesson_progress_matn_id_fkey" FOREIGN KEY ("matn_id") REFERENCES "mutoon"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "matn_lesson_progress_user_matn_idx" ON "matn_lesson_progress"("user_id", "matn_id");
CREATE INDEX IF NOT EXISTS "matn_lesson_progress_matn_id_idx" ON "matn_lesson_progress"("matn_id");