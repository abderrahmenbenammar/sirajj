-- Add explicit stage ordering column to mutoon
ALTER TABLE "mutoon" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0;

-- Backfill existing mutoon sequentially by creation date (oldest = stage 1)
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "created_at" ASC, "id" ASC) AS rn
  FROM "mutoon"
)
UPDATE "mutoon" m
SET "sort_order" = ranked.rn
FROM ranked
WHERE m."id" = ranked."id"
  AND m."sort_order" = 0;

-- Index for ordered stage queries
CREATE INDEX IF NOT EXISTS "mutoon_sort_order_idx" ON "mutoon"("sort_order", "created_at");