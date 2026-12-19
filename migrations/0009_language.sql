CREATE TABLE IF NOT EXISTS language_analysis (
  context_id TEXT PRIMARY KEY REFERENCES contexts(id) NOT NULL,
  analysis TEXT NOT NULL CHECK(json_valid(analysis)),
  recorded_ms INTEGER NOT NULL DEFAULT (unixepoch('subsec')*1000)
);
CREATE TABLE IF NOT EXISTS original_occurrences (
  context_id TEXT NOT NULL REFERENCES contexts(id),
  position INTEGER NOT NULL,
  surface TEXT NOT NULL,
  lemma TEXT NOT NULL,
  reading TEXT NOT NULL,
  accent TEXT,
  PRIMARY KEY(context_id,position)
);
