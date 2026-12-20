CREATE TABLE IF NOT EXISTS vocabulary_choices (
  word_id TEXT PRIMARY KEY REFERENCES vocabulary(id),
  choice TEXT NOT NULL CHECK(choice IN ('include','exclude'))
);

CREATE VIEW IF NOT EXISTS mined_terms AS
  SELECT o.context_id,o.lemma FROM occurrences o JOIN contexts c ON c.id=o.context_id
  WHERE c.card_id GLOB 'mine-*' AND o.position=-1 AND o.reading=''
    AND length(o.lemma) BETWEEN 1 AND 64 AND o.lemma NOT GLOB '*[^ぁ-ゖァ-ヺー一-龯々]*'
    AND NOT EXISTS (SELECT 1 FROM vocabulary v WHERE v.term=o.lemma);

INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status)
  SELECT 'mined:'||t.lemma,t.lemma,'','DECK'
  FROM mined_terms t JOIN attempts a ON a.context_id=t.context_id
  WHERE a.undone=0 GROUP BY t.lemma;

CREATE TRIGGER IF NOT EXISTS track_mined_term AFTER INSERT ON attempts WHEN NEW.undone=0 BEGIN
  INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status)
    SELECT 'mined:'||lemma,lemma,'','DECK' FROM mined_terms WHERE context_id=NEW.context_id;
END;
