ALTER TABLE users
  ADD COLUMN IF NOT EXISTS attendance_verified_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS standalone_exam_id UUID,
  ADD COLUMN IF NOT EXISTS transcript_text TEXT;