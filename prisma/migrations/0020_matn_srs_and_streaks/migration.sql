-- Prisma migration 0020_matn_srs_and_streaks
-- Per-student spaced repetition (SM-2) progress for matn quizzes and daily
-- study streaks/XP for the Duolingo-style الحفظ والتسميع module.

CREATE TABLE IF NOT EXISTS matn_quiz_progress (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  matn_id TEXT NOT NULL REFERENCES mutoon(id) ON DELETE CASCADE,
  quiz_id TEXT NOT NULL REFERENCES matn_quizzes(id) ON DELETE CASCADE,
  ease_factor DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  interval_days INTEGER NOT NULL DEFAULT 0,
  repetitions INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  last_score INTEGER NOT NULL DEFAULT 0,
  best_score INTEGER NOT NULL DEFAULT 0,
  mastery_level INTEGER NOT NULL DEFAULT 0,
  next_review_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  last_reviewed_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS matn_quiz_progress_user_quiz_key
  ON matn_quiz_progress(user_id, quiz_id);
CREATE INDEX IF NOT EXISTS matn_quiz_progress_user_due_idx
  ON matn_quiz_progress(user_id, next_review_at);
CREATE INDEX IF NOT EXISTS matn_quiz_progress_user_matn_idx
  ON matn_quiz_progress(user_id, matn_id);
CREATE INDEX IF NOT EXISTS matn_quiz_progress_matn_id_idx
  ON matn_quiz_progress(matn_id);
CREATE INDEX IF NOT EXISTS matn_quiz_progress_quiz_id_idx
  ON matn_quiz_progress(quiz_id);

CREATE TABLE IF NOT EXISTS user_study_streaks (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  total_xp INTEGER NOT NULL DEFAULT 0,
  today_xp INTEGER NOT NULL DEFAULT 0,
  daily_goal_xp INTEGER NOT NULL DEFAULT 50,
  last_study_date TEXT,
  streak_freeze_count INTEGER NOT NULL DEFAULT 1,
  last_freeze_week TEXT,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);