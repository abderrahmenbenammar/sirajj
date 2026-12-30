-- Prisma migration 0026_library_volumes
-- Stores individual PDF volumes for single- and multi-volume library items.
-- library_items remains the source of truth for metadata, covers, and course references;
-- library_items.content_url keeps the first volume URL for backward compatibility.

CREATE TABLE IF NOT EXISTS library_volumes (
  id                UUID           NOT NULL DEFAULT gen_random_uuid(),
  library_item_id   UUID           NOT NULL,
  volume_number     INTEGER        NOT NULL,
  title_ar          TEXT           NOT NULL,
  title_en          TEXT           NOT NULL,
  file_url          TEXT           NOT NULL,
  storage_key       TEXT,
  original_filename TEXT,
  size_bytes        INTEGER,
  pages             INTEGER,
  created_at        TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT library_volumes_pkey PRIMARY KEY (id),
  CONSTRAINT chk_library_volumes_number_pos CHECK (volume_number >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS library_volumes_item_volume_key
  ON library_volumes(library_item_id, volume_number);

CREATE INDEX IF NOT EXISTS idx_library_volumes_item_id
  ON library_volumes(library_item_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'library_volumes_library_item_id_fkey'
  ) THEN
    ALTER TABLE library_volumes
      ADD CONSTRAINT library_volumes_library_item_id_fkey
      FOREIGN KEY (library_item_id) REFERENCES library_items(id)
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    DROP TRIGGER IF EXISTS trg_library_volumes_updated ON library_volumes;
    CREATE TRIGGER trg_library_volumes_updated
      BEFORE UPDATE ON library_volumes
      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  END IF;
END
$$;