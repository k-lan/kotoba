CREATE TABLE IF NOT EXISTS word_marks (
  word_id TEXT PRIMARY KEY REFERENCES vocabulary(id),
  status TEXT NOT NULL CHECK(status IN ('UNKNOWN','DECK','KNOWN')),
  after_seq INTEGER NOT NULL
);
