CREATE TABLE IF NOT EXISTS vocabulary (
  id TEXT PRIMARY KEY NOT NULL,
  term TEXT NOT NULL,
  reading TEXT NOT NULL DEFAULT '',
  source_status TEXT NOT NULL DEFAULT '',
  UNIQUE(term, reading)
);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY NOT NULL,
  sentence TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  definition TEXT NOT NULL DEFAULT '',
  audio_key TEXT,
  image_key TEXT,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
  card_id TEXT NOT NULL REFERENCES cards(id),
  skill TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  due_ms INTEGER NOT NULL,
  state_json TEXT NOT NULL CHECK(json_valid(state_json)),
  PRIMARY KEY(card_id, skill)
);
CREATE INDEX IF NOT EXISTS scheduled_due ON schedules(skill, due_ms);
CREATE TABLE IF NOT EXISTS reviews (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT UNIQUE NOT NULL,
  card_id TEXT NOT NULL REFERENCES cards(id),
  skill TEXT NOT NULL,
  reviewed_ms INTEGER NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 4),
  event_json TEXT NOT NULL CHECK(json_valid(event_json))
);
CREATE INDEX IF NOT EXISTS reviews_history ON reviews(card_id, skill, reviewed_ms);
