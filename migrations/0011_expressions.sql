CREATE TABLE IF NOT EXISTS expressions (
  id TEXT PRIMARY KEY NOT NULL,
  english TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  suggestions TEXT CHECK(suggestions IS NULL OR json_valid(suggestions)),
  created_ms INTEGER NOT NULL
);
