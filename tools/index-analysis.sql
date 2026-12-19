INSERT OR IGNORE INTO original_occurrences
 SELECT o.* FROM occurrences o JOIN language_analysis a ON o.context_id=a.context_id
 WHERE json_type(a.analysis,'$.target')='array' OR json_type(a.analysis,'$.shared')='array';

WITH targets AS (
 SELECT context_id,analysis->>'$.target[0]' term,analysis->>'$.target[1]' reading
 FROM language_analysis WHERE json_type(analysis,'$.target')='array'
 UNION ALL
 SELECT a.context_id,j.value->>0,j.value->>1 FROM language_analysis a,json_each(a.analysis,'$.shared') j
)
INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status)
 SELECT 'analysis:'||lower(hex(randomblob(16))),t.term,t.reading,'DECK'
 FROM targets t WHERE NOT EXISTS (
   SELECT 1 FROM vocabulary v WHERE v.term=t.term AND
   (v.reading=t.reading OR (v.reading='' AND t.term=t.reading))
 ) GROUP BY t.term,t.reading;

WITH updates AS (
 SELECT context_id,-1 position,analysis->>'$.target[0]' surface,analysis->>'$.target[0]' lemma,analysis->>'$.target[1]' reading
 FROM language_analysis WHERE json_type(analysis,'$.target')='array'
 UNION ALL
 SELECT context_id,analysis->>'$.patch[0]',analysis->>'$.patch[1][0]',analysis->>'$.target[0]',analysis->>'$.target[1]'
 FROM language_analysis WHERE json_type(analysis,'$.patch')='array' AND json_type(analysis,'$.patch[2]') IS NULL
)
INSERT INTO occurrences(context_id,position,surface,lemma,reading,accent)
 SELECT u.context_id,u.position,u.surface,u.lemma,
 CASE WHEN u.lemma=u.reading AND EXISTS (SELECT 1 FROM vocabulary v WHERE v.term=u.lemma AND v.reading='')
   THEN '' ELSE u.reading END,NULL
 FROM updates u WHERE true
 ON CONFLICT(context_id,position) DO UPDATE SET surface=excluded.surface,lemma=excluded.lemma,reading=excluded.reading,accent=NULL;
