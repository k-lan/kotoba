CREATE TABLE IF NOT EXISTS lookup_details (
  id TEXT PRIMARY KEY NOT NULL,
  detail TEXT NOT NULL CHECK(json_valid(detail))
);
