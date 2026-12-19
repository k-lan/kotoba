UPDATE occurrences AS o SET surface=c.raw->>'$.annotation[1][0][0]',
  lemma=c.raw->>'$.annotation[1][0][0]',reading=coalesce(c.raw->>'$.annotation[1][0][1]',''),
  accent=c.raw->>'$.annotation[1][0][2]'
  FROM contexts c WHERE o.context_id=c.id AND o.position=-1 AND instr(c.target,'[')>0
    AND json_array_length(c.raw,'$.annotation[1]')=1 AND json_type(c.raw,'$.annotation[1][0]')='array'
    AND length(c.raw->>'$.annotation[1][0][0]')>0;

INSERT OR IGNORE INTO occurrences(context_id,position,surface,lemma,reading,accent)
  SELECT c.id,-2-t.key,t.value->>0,coalesce(nullif(t.value->>5,''),t.value->>0),
    coalesce(t.value->>1,''),t.value->>2
  FROM contexts c,json_each(c.raw,'$.annotation[1]') t
  WHERE instr(c.target,'{,}')>0 AND t.type='array';

WITH RECURSIVE kana(original,rest,normalized) AS (
  SELECT DISTINCT reading,reading,'' FROM occurrences
    WHERE reading GLOB '*[ァ-ヶ]*' AND length(reading)<=128
  UNION ALL
  SELECT original,substr(rest,2),normalized||CASE WHEN substr(rest,1,1) GLOB '[ァ-ヶ]'
    THEN char(unicode(rest)-96) ELSE substr(rest,1,1) END FROM kana WHERE rest<>''
), forms AS MATERIALIZED (SELECT original,normalized FROM kana WHERE rest='')
UPDATE occurrences AS o SET reading=f.normalized FROM forms f
  WHERE o.reading=f.original AND EXISTS (SELECT 1 FROM vocabulary WHERE term=o.lemma AND reading=f.normalized)
    AND NOT EXISTS (SELECT 1 FROM vocabulary WHERE term=o.lemma AND reading=f.original);

INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status)
  SELECT 'deck:'||min(context_id),lemma,reading,'DECK' FROM occurrences o
  WHERE position=-1 AND length(reading)>0 AND lemma NOT GLOB '*[^ぁ-ゖァ-ヺー一-龯々]*'
    AND reading NOT GLOB '*[^ぁ-ゖァ-ヺー]*' AND NOT EXISTS (SELECT 1 FROM vocabulary WHERE term=o.lemma)
  GROUP BY lemma,reading;

CREATE VIEW IF NOT EXISTS live_contexts AS
  SELECT * FROM contexts c WHERE c.card_id IS NULL OR c.id=(
    SELECT id FROM contexts x WHERE x.card_id=c.card_id ORDER BY first_seq DESC,rowid DESC LIMIT 1
  );

CREATE TABLE IF NOT EXISTS attempts (
  seq INTEGER PRIMARY KEY REFERENCES reviews(seq),
  context_id TEXT NOT NULL REFERENCES contexts(id),
  skill TEXT NOT NULL,
  at_ms INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  duration_ms INTEGER,
  reveal_ms INTEGER,
  hint INTEGER,
  replays INTEGER,
  lookups INTEGER,
  undone INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_context ON attempts(context_id,undone,at_ms);
CREATE INDEX IF NOT EXISTS observation_context ON observations(kind,json_extract(payload,'$.context'));
CREATE INDEX IF NOT EXISTS observation_word ON observations(kind,json_extract(payload,'$.wordId'));
CREATE INDEX IF NOT EXISTS context_targets ON occurrences(lemma,context_id) WHERE position=-1;
CREATE VIEW IF NOT EXISTS attempt_source AS
  SELECT r.seq,(SELECT id FROM contexts WHERE card_id=r.card_id AND first_seq<=r.seq
    ORDER BY first_seq DESC,rowid DESC LIMIT 1) context_id,
    r.skill,r.reviewed_ms,r.rating,coalesce(event_json->>'$.elapsedMs',event_json->>'$.time') duration_ms,
    event_json->>'$.evidence.flipMs' reveal_ms,(event_json->>'$.evidence.hintMs')>=0 hint,
    event_json->>'$.evidence.promptReplays' replays,event_json->>'$.evidence.lookups' lookups,
    json_extract(event_json,'$.undone') IS NOT NULL undone FROM reviews r;
INSERT OR IGNORE INTO attempts SELECT * FROM attempt_source;
CREATE TRIGGER IF NOT EXISTS capture_attempt AFTER INSERT ON reviews BEGIN
  INSERT INTO attempts SELECT * FROM attempt_source WHERE seq=NEW.seq;
END;
CREATE TRIGGER IF NOT EXISTS revise_attempt AFTER UPDATE OF event_json ON reviews BEGIN
  UPDATE attempts SET undone=json_extract(NEW.event_json,'$.undone') IS NOT NULL WHERE seq=NEW.seq;
END;

CREATE VIEW IF NOT EXISTS word_attempts AS
  SELECT w.word_id,a.* FROM word_contexts w JOIN attempts a ON a.context_id=w.context_id
  WHERE w.position=-1 AND a.undone=0;
