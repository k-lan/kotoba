CREATE TABLE IF NOT EXISTS contexts (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  card_id TEXT REFERENCES cards(id),
  first_seq INTEGER,
  sentence TEXT NOT NULL,
  target TEXT,
  audio TEXT,
  image TEXT,
  raw TEXT NOT NULL CHECK(json_valid(raw)),
  recorded_ms INTEGER NOT NULL DEFAULT (unixepoch('subsec')*1000)
);
CREATE INDEX IF NOT EXISTS by_source ON contexts(source);
CREATE INDEX IF NOT EXISTS card_versions ON contexts(card_id,first_seq);

CREATE TABLE IF NOT EXISTS occurrences (
  context_id TEXT NOT NULL REFERENCES contexts(id),
  position INTEGER NOT NULL,
  surface TEXT NOT NULL,
  lemma TEXT NOT NULL,
  reading TEXT NOT NULL,
  accent TEXT,
  PRIMARY KEY(context_id,position)
);
CREATE INDEX IF NOT EXISTS by_lemma ON occurrences(lemma,reading);
CREATE VIEW IF NOT EXISTS word_contexts AS
  SELECT o.*,v.id word_id FROM occurrences o JOIN vocabulary v
  ON v.term=o.lemma AND (v.reading=o.reading OR
    (o.reading='' AND NOT EXISTS (SELECT 1 FROM vocabulary alt WHERE alt.term=v.term AND alt.id<>v.id)));
CREATE VIEW IF NOT EXISTS word_reviews AS
  SELECT w.word_id,w.context_id,r.* FROM word_contexts w
  JOIN contexts v1 ON v1.id=w.context_id
  JOIN reviews r ON r.card_id=v1.card_id AND w.position=-1 AND w.context_id=(
    SELECT c.id FROM contexts c WHERE c.card_id=r.card_id AND c.first_seq<=r.seq
    ORDER BY c.first_seq DESC,c.rowid DESC LIMIT 1
  ) WHERE json_extract(r.event_json,'$.undone') IS NULL;

CREATE TRIGGER IF NOT EXISTS index_context AFTER INSERT ON contexts BEGIN
  INSERT INTO occurrences
    SELECT NEW.id,-1,NEW.target,NEW.target,coalesce(NEW.raw->>'$.targetReading',''),NEW.raw->>'$.targetAccent'
    WHERE length(NEW.target)>0;
  INSERT INTO occurrences
    SELECT NEW.id,t.key,t.value->>0,coalesce(nullif(t.value->>5,''),t.value->>0),
      coalesce(t.value->>1,''),t.value->>2
    FROM json_each(NEW.raw,'$.tokens') t WHERE t.type='array';
END;

INSERT OR IGNORE INTO contexts(id,source,card_id,first_seq,sentence,target,audio,image,raw)
  SELECT c.id,'deck',c.id,0,c.sentence,c.target,c.audio_key,c.image_key,
    json_object('definition',c.definition,'createdMs',c.created_ms,'annotation',json(d.detail),
      'tokens',json(d.detail->0),
      'targetReading',CASE WHEN d.detail->>'$[1][0][0]'=c.target THEN d.detail->>'$[1][0][1]' END,
      'targetAccent',CASE WHEN d.detail->>'$[1][0][0]'=c.target THEN d.detail->>'$[1][0][2]' END)
  FROM cards c LEFT JOIN lookup_details d USING(id);

CREATE TRIGGER IF NOT EXISTS version_card AFTER UPDATE OF sentence,target,definition,audio_key,image_key ON cards BEGIN
  INSERT INTO contexts(id,source,card_id,first_seq,sentence,target,audio,image,raw)
    SELECT lower(hex(randomblob(16))),'edit',NEW.id,(SELECT coalesce(max(seq),0)+1 FROM reviews),
      NEW.sentence,NEW.target,NEW.audio_key,NEW.image_key,
      json_object('definition',NEW.definition,'previous',p.id,
        'tokens',CASE WHEN p.sentence=NEW.sentence THEN json(p.raw->'$.tokens') END,
        'targetReading',CASE WHEN p.target=NEW.target THEN p.raw->>'$.targetReading' END,
        'targetAccent',CASE WHEN p.target=NEW.target THEN p.raw->>'$.targetAccent' END)
    FROM contexts p WHERE p.card_id=NEW.id ORDER BY p.first_seq DESC,p.rowid DESC LIMIT 1;
END;

CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY NOT NULL,
  session TEXT NOT NULL,
  kind TEXT NOT NULL,
  at_ms INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  received_ms INTEGER NOT NULL DEFAULT (unixepoch('subsec')*1000)
);
CREATE INDEX IF NOT EXISTS session_history ON observations(session,at_ms);
CREATE INDEX IF NOT EXISTS observed_words ON observations(json_extract(payload,'$.lemma'),at_ms);

CREATE TRIGGER IF NOT EXISTS new_card_context AFTER INSERT ON cards BEGIN
  INSERT INTO contexts(id,source,card_id,first_seq,sentence,target,audio,image,raw)
    VALUES(NEW.id,'card',NEW.id,0,NEW.sentence,NEW.target,NEW.audio_key,NEW.image_key,
      json_object('definition',NEW.definition,'createdMs',NEW.created_ms));
END;
