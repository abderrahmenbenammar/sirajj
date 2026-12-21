ALTER TABLE "exams"
  ADD COLUMN IF NOT EXISTS "attendance_session_id" UUID;

CREATE TABLE IF NOT EXISTS "attendance_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "course_id" UUID NOT NULL,
  "lesson_id" UUID,
  "created_by_id" UUID NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "code_hash" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "is_open" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_sessions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "attendance_sessions_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "attendance_sessions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_attendance_sessions_course_id" ON "attendance_sessions"("course_id");
CREATE INDEX IF NOT EXISTS "idx_attendance_sessions_expires_at" ON "attendance_sessions"("expires_at");

CREATE TABLE IF NOT EXISTS "attendance_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'verified',
  "method" VARCHAR(24) NOT NULL DEFAULT 'code',
  "verified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ip_hash" VARCHAR(128),
  "user_agent" VARCHAR(300),
  CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "attendance_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_records_session_id_student_id_key" ON "attendance_records"("session_id", "student_id");
CREATE INDEX IF NOT EXISTS "idx_attendance_records_student_id" ON "attendance_records"("student_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exams_attendance_session_id_fkey'
  ) THEN
    ALTER TABLE "exams"
      ADD CONSTRAINT "exams_attendance_session_id_fkey"
      FOREIGN KEY ("attendance_session_id") REFERENCES "attendance_sessions"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
