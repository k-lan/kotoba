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

test("listening counts distinct study days, resets with assistance, follows undo and ignores text prompts", async t => {
  const db = setup();
  t.after(() => db.sql.close());
  const days = async () => (await (await progress(db)).json()).reviews.find(r => r.id === "cat").listeningDays;
  let n = 2;
  function add(day, changes = {}, rating = 3) {
    const evidence = { prompt:"audio", heard:true, hintMs:-1, promptReplays:0, lookups:0, ...changes };
    db.sql.prepare("INSERT INTO reviews VALUES(?,?,'a','listening',?,?,?)")
      .run(++n,"test"+n,day*86400000+n,rating,JSON.stringify({ evidence }));
  }
  assert.equal(await days(), 0);
  add(1);
  add(1);
  add(2,{prompt:"text"});
  add(2,{heard:false});
  assert.equal(await days(), 1);
  add(3,{},4);
  assert.equal(await days(), 2);
  add(4,{promptReplays:1});
  assert.equal(await days(), 0);
  db.sql.prepare("UPDATE reviews SET event_json=json_set(event_json,'$.undone',1) WHERE seq=?").run(n);
  assert.equal(await days(), 2);
  add(5,{},2);
  assert.equal(await days(), 0);
  add(6);
  assert.equal(await days(), 1);
  const entry = await (await profile(db,post({id:"cat"}))).json();
  assert.equal(entry.skills.find(s => s.skill==="reading").total, 1);
});

test("word estimates separate evidence, ignored entries, sound cues and unmatched spellings", async () => {
  const { coverage } = await import("../src/features/vocabulary/coverage.ts");
  const word = (id, text, reading, status="KNOWN") => ({id,word:text,reading,status});
  const words = [
    word("cat","猫","ねこ"), word("duplicate","猫","ネコ"), word("dog","犬","いぬ","IGNORED"),
    word("rain","雨","あめ","UNKNOWN"), word("cue","（拍手）",""),word("sound","えーと",""),
    word("slang","やばっ",""), word("weak","鳥","とり"),word("hidden","牛","うし"),
    word("a","人気","にんき"),word("b","人気","ひとけ"),
  ];
  words[8].choice="exclude";
  const progress = {map:new Map([["rain",{listeningDays:2}],["weak",{misses:1}],["dog",{listeningDays:4}]]),category:()=>""};
  const stats = coverage(words,progress);
  assert.equal(stats.estimate,5);
  assert.equal(stats.heard,1);
  assert.deepEqual(words.filter(w => !stats.states.has(w.id)).map(w => w.id),["dog","cue","sound","hidden"]);
  assert.equal(stats.states.get("weak"),"学習中");
  assert.equal(stats.states.get("slang"),"習得済み");
  words[2].choice="include";
  assert.equal(coverage(words,progress).estimate,6);
});

test("vocabulary keeps colloquialisms and mimetics while suppressing nonwords", async () => {
  const { indexWords } = await import("../src/features/vocabulary/data.ts");
  const terms = ["っす","ううん","ええ","どきどき","ていうか","はは","ん","オッケー"];
  const words = [...terms,"アハハハ","…","（笑い声）","っ"].map(word => ({id:word,word,reading:"",status:"KNOWN"}));
  const ignored = {word:"猫",reading:"ねこ",status:"IGNORED",id:"cat"};
  const { index } = indexWords([...words,ignored]);
  assert.deepEqual(index.map(w => w.word.word),terms);
  assert.equal(indexWords([{...ignored,choice:"include"}]).index.length,1);
});
