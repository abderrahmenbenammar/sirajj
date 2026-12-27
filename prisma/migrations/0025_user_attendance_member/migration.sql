-- Add manual in-person attendance flag for targeting attendance notifications.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "is_attendance_member" BOOLEAN NOT NULL DEFAULT false;