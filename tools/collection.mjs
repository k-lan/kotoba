import { readFileSync, writeFileSync } from "node:fs";
import { FSRSBinding } from "@open-spaced-repetition/binding";
import { createEmptyCard } from "ts-fsrs";
import { inspect, profile } from "./inspect.mjs";
import { sourcePath } from "./sources.mjs";
import { mapNotes } from "../src/features/anki/parser.ts";

const weights = JSON.parse(readFileSync("private/weights.json", "utf8"));
const model = new FSRSBinding(weights);
const dayMs = 86400000;
const day = time => Math.floor((time + 5 * 3600000) / dayMs);
const grades = ["", "again", "hard", "good", "easy"];
const result = await inspect(sourcePath("anki"), db => {
  const { types } = profile(db);
  if (types.length !== 1) throw new Error("Expected the baseline single note type");
  const column = name => types[0].fields.findIndex(f => f.name === name);
  const fields = {
    sentence: column("Sentence"), target: column("Target Word"),
    definition: column("Definitions"), image: column("Screenshot"), audio: column("Sentence Audio"),
  };
  if (Object.values(fields).includes(-1)) throw new Error("Check note field names");
  const histories = new Map();
  const events = db.prepare("SELECT id,cid,ease,type FROM revlog ORDER BY id").all();
  for (const { id, cid, ease, type } of events) {
    if (!grades[ease] || type < 0 || type > 2) throw new Error("Unexpected history type");
    const prior = histories.get(cid);
    const gap = prior ? day(id) - day(prior.last) : 0;
    const memory = model.nextStates(prior?.memory, 0.9, gap)[grades[ease]].memory;
    histories.set(cid, { memory, first: prior?.first ?? id, last: id });
  }
  const rows = db.prepare("SELECT c.*, n.flds FROM cards c JOIN notes n ON n.id=c.nid").all();
  const anchor = rows.filter(r => r.queue === 2 && histories.has(r.id))
    .sort((a,b) => histories.get(b.id).last - histories.get(a.id).last)[0];
  const epoch = day(histories.get(anchor.id).last) - (anchor.due - anchor.ivl);
  const cards = rows.map(row => {
    if (![-1,2].includes(row.queue)) throw new Error("Check queue types before converting");
    const [note] = mapNotes([row.flds.split("\x1f")], fields);
    const history = histories.get(row.id);
    const schedule = createEmptyCard(new Date(row.id));
    if (history) {
      Object.assign(schedule, {
        stability: history.memory.stability, difficulty: history.memory.difficulty,
        scheduled_days: row.ivl, reps: row.reps, lapses: row.lapses,
        state: row.type, last_review: new Date(history.last),
        due: new Date(row.type === 3 ? row.due * 1000 : (epoch + row.due) * dayMs - 5 * 3600000),
      });
    } else if (row.queue !== -1) throw new Error("Active card without review history");
    return {
      id: "anki:" + row.id, note, added: row.id, introduced: history?.first,
      schedule, suspended: row.queue === -1, ankiDue: row.due, ankiQueue: row.queue,
    };
  });
  if (cards.length !== 5199 || events.length !== 81829) throw new Error("Expected the December baseline");
  writeFileSync("private/notes.json", JSON.stringify(Object.fromEntries(
    rows.map(row => ["anki:" + row.id, row.flds.split("\x1f")]),
  )));
  writeFileSync("private/collection.json", JSON.stringify({ cards, weights }));
  return { count: cards.length, reviews: events.length, suspended: cards.filter(c => c.suspended).length,
    due: cards.filter(c => !c.suspended && c.schedule.due <= new Date()).length, epoch };
});
console.log(result);
