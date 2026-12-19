export const words = `INSERT INTO vocabulary(id,term,reading,source_status)
SELECT 'migaku:' || source_id, json_extract(payload,'$.dictForm'),
  json_extract(payload,'$.secondary'),json_extract(payload,'$.knownStatus')
FROM source_rows WHERE snapshot=? AND kind='WordList'
ON CONFLICT(id) DO NOTHING`;

export const cards = `INSERT INTO cards(id,sentence,target,definition,audio_key,image_key,created_ms)
SELECT value->>'$.id',value->>'$.note.ja',value->>'$.note.target',value->>'$.note.definition',
  nullif(value->>'$.note.audio',''),nullif(value->>'$.note.image',''),value->>'$.added'
FROM json_each(?) WHERE 1 ON CONFLICT(id) DO NOTHING`;

export const schedules = `INSERT INTO schedules(card_id,skill,due_ms,state_json,suspended)
SELECT value->>'$.id',CASE WHEN value->>'$.note.audio' = '' THEN 'reading' ELSE 'listening' END,
  value->>'$.dueMs',value->'$.schedule',value->>'$.suspended'
FROM json_each(?) WHERE 1 ON CONFLICT(card_id,skill) DO NOTHING`;

export const reviews = `INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json)
SELECT 'anki:' || r.source_id, s.card_id, s.skill, CAST(r.source_id AS INTEGER),
  CAST(r.payload->>'$.ease' AS INTEGER),r.payload
FROM source_rows r JOIN schedules s ON s.card_id='anki:' || (r.payload->>'$.cid')
WHERE r.snapshot=? AND r.kind='revlog' AND s.skill IN ('listening','reading')
ORDER BY CAST(r.source_id AS INTEGER)
ON CONFLICT(event_id) DO NOTHING`;

export const model = `INSERT INTO fsrs_models(id,version,weights,evaluation)
VALUES(?, 'FSRS-6', ?, ?) ON CONFLICT(id) DO NOTHING`;
