CREATE TABLE IF NOT EXISTS "matn_path_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "lessons_per_stage" INTEGER NOT NULL DEFAULT 5,
  "questions_per_lesson" INTEGER NOT NULL DEFAULT 5,
  "trophy_questions_count" INTEGER NOT NULL DEFAULT 5,
  "reorder_max_words" INTEGER NOT NULL DEFAULT 18,
  "rotate_questions_across_lessons" BOOLEAN NOT NULL DEFAULT true,
  "pass_threshold" INTEGER NOT NULL DEFAULT 85,
  "enforce_sequence" BOOLEAN NOT NULL DEFAULT true,
  "strict_lesson_mode" BOOLEAN NOT NULL DEFAULT true,
  "admin_bypass_lock" BOOLEAN NOT NULL DEFAULT true,
  "surprise_enabled" BOOLEAN NOT NULL DEFAULT true,
  "pre_trophy_surprise_count" INTEGER NOT NULL DEFAULT 1,
  "trophy_surprise_count" INTEGER NOT NULL DEFAULT 2,
  "surprise_include_in_total" BOOLEAN NOT NULL DEFAULT false,
  "lesson_xp" INTEGER NOT NULL DEFAULT 15,
  "trophy_xp" INTEGER NOT NULL DEFAULT 30,
  "daily_goal_options" JSONB NOT NULL DEFAULT '[30,50,100,150]'::jsonb,
  "lesson_blueprints" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "matn_path_settings_pkey" PRIMARY KEY ("id")
);