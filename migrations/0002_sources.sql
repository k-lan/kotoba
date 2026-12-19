CREATE TABLE IF NOT EXISTS source_rows (
  snapshot TEXT NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(snapshot, kind, source_id)
);
CREATE TABLE IF NOT EXISTS source_manifests (
  snapshot TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
