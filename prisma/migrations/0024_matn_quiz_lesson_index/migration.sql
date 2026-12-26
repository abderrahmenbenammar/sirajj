-- Add optional explicit lesson slot to matn_quizzes (0..lessonsPerStage-1).
-- NULL preserves legacy shared-pool rotation behavior.
ALTER TABLE "matn_quizzes"
  ADD COLUMN IF NOT EXISTS "lesson_index" INTEGER;

CREATE INDEX IF NOT EXISTS "matn_quizzes_matn_lesson_idx"
  ON "matn_quizzes" ("matn_id", "lesson_index");