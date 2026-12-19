ALTER TABLE schedules ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1));
CREATE TABLE IF NOT EXISTS fsrs_models (
  id TEXT PRIMARY KEY NOT NULL,
  version TEXT NOT NULL,
  weights TEXT NOT NULL CHECK(json_valid(weights) AND json_array_length(weights) = 21),
  evaluation TEXT NOT NULL CHECK(json_valid(evaluation))
);
CREATE INDEX IF NOT EXISTS active_due ON schedules(suspended, due_ms);
