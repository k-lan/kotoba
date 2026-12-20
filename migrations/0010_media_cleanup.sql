CREATE TABLE IF NOT EXISTS pending_media_deletes (
  pack TEXT PRIMARY KEY NOT NULL CHECK (pack GLOB 'mining/*')
);
