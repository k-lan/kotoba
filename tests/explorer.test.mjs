import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { database } from "./database.mjs";
import { profile, progress } from "../worker/explorer.ts";

const run = (db, name) => db.sql.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
const post = (data) => new Request("https://example.org", { method: "POST", body: JSON.stringify(data) });
function setup() {
  const db = database();
  run(db, "0001_study");
  run(db, "0003_fsrs");
  run(db, "0005_lookup");
  db.sql.exec(`INSERT INTO vocabulary VALUES ('cat','猫','ねこ','KNOWN'),('dog','犬','いぬ','KNOWN');
 INSERT INTO cards(id,sentence,target,audio_key,created_ms) VALUES ('a','猫がいる','猫[ねこ]','a.mp3',1),('b','白い猫です','白い','b.mp3',1),('c','猫もいます','犬{,}猫','c.mp3',1),('d','白い猫がいる','白い','a.mp3',1);
 INSERT INTO lookup_details VALUES ('a','[[["猫","ねこ"]],[["猫","ねこ"]]]'),('b','[["白い",["猫","ネコ"],"です"],[["白い","しろい"]]]'),('c','[[["猫","ねこ"]],[["犬","いぬ"],",",["猫","ねこ"]]]'),('d','[[["猫","ねこ"]],[]]');
 INSERT INTO reviews VALUES (1,'x','a','listening',1,1,'{"time":1000}'),(2,'y','c','listening',2,3,'{}');`);
  run(db, "0007_intelligence");
  run(db, "0008_evidence");
  run(db, "0008_evidence");
  return db;
}
test("single, shared and kana targets preserve rating attribution", async () => {
  const db = setup();
  const entry = async () => (await profile(db, post({ id: "cat" }))).json();
  assert.equal((await entry()).history.length, 1);
  assert.equal((await entry()).skills[0].duration, 1000);
  db.sql.exec(
    `INSERT INTO reviews VALUES(3,'z','a','listening',3,3,'{"elapsedMs":2000,"evidence":{"flipMs":1200,"hintMs":200,"promptReplays":1,"lookups":0}}')`,
  );
  const data = await (await progress(db)).json();
  assert.equal(data.reviews[0].latency, 1200);
  assert.equal(data.reviews[0].assisted, 1);
  db.sql.exec("UPDATE reviews SET event_json=json_set(event_json,'$.undone','yes') WHERE seq=3");
  assert.deepEqual(
    (await entry()).history.map((r) => r.rating),
    [1],
  );
  assert.equal(db.sql.prepare("SELECT count(*) n FROM reviews").get().n, 3);
  db.sql.close();
});

test("forecasts use the active schedule and leave its revision untouched", async () => {
  const db = setup();
  const now = new Date();
  const card = { ...createEmptyCard(now), state: 2, stability: 5, difficulty: 4, last_review: now };
  db.sql
    .prepare("INSERT INTO fsrs_models VALUES ('local','FSRS-6',?,'{}')")
    .run(JSON.stringify(generatorParameters().w));
  db.sql.prepare("INSERT INTO schedules VALUES('a','listening',4,?,?,0)").run(+now, JSON.stringify(card));
  const view = await (await profile(db, post({ id: "cat" }))).json();
  assert.equal(view.forecast.length, 1);
  assert.equal(view.forecast[0].recall, 100);
  assert.equal(db.sql.prepare("select revision from schedules").get().revision, 4);
  db.sql.close();
});
