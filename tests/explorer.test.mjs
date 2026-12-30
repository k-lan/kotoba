import { createEmptyCard } from "ts-fsrs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitter } from "./splitter.mjs";
import { addModel, database, migrate } from "./database.mjs";
import { chooseWord, profile, progress } from "../worker/explorer.ts";

const post = (data) => new Request("https://example.org", { method: "POST", body: JSON.stringify(data) });
function setup() {
  const db = database("0001_study", "0003_fsrs", "0005_lookup");
  db.sql.exec(`INSERT INTO vocabulary VALUES ('cat','猫','ねこ','KNOWN'),('dog','犬','いぬ','KNOWN');
 INSERT INTO cards(id,sentence,target,audio_key,created_ms) VALUES ('a','猫がいる','猫[ねこ]','a.mp3',1),('b','白い猫です','白い','b.mp3',1),('c','猫もいます','犬{,}猫','c.mp3',1),('d','白い猫がいる','白い','a.mp3',1);
 INSERT INTO lookup_details VALUES ('a','[[["猫","ねこ"]],[["猫","ねこ"]]]'),('b','[["白い",["猫","ネコ"],"です"],[["白い","しろい"]]]'),('c','[[["猫","ねこ"]],[["犬","いぬ"],",",["猫","ねこ"]]]'),('d','[[["猫","ねこ"]],[]]');
 INSERT INTO reviews VALUES (1,'x','a','listening',1,1,'{"time":1000}'),(2,'y','c','listening',2,3,'{}');`);
  migrate(db, "0007_intelligence", "0008_evidence", "0008_evidence", "0012_vocabulary", "0013_word_marks");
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
  addModel(db);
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

test("manual state keeps history, refuses ambiguous readings and yields to later reviews", async t => {
  const db = setup();
  t.after(() => db.sql.close());
  const mark = async (word,reading,status) => chooseWord(db,post({word,reading,status}));
  const score = async () => (await (await progress(db)).json()).reviews.find(row => row.id === "cat");
  assert.equal((await score()).misses,1);
  assert.ok((await mark("猫","","KNOWN")).ok);
  assert.equal(await score(),undefined);
  assert.equal((await (await profile(db,post({id:"cat"}))).json()).history.length,1);
  db.sql.exec(`INSERT INTO reviews VALUES(3,'z','a','listening',3,1,'{"elapsedMs":1200}')`);
  assert.equal((await score()).misses,1);
  db.sql.exec("INSERT INTO vocabulary VALUES ('life','生','せい','KNOWN'),('raw','生','なま','UNKNOWN')");
  assert.equal((await mark("生","","KNOWN")).status,409);
  assert.equal((await (await mark("生","なま","KNOWN")).json()).id,"raw");
});

test("one dictionary entry and reading count once, preserving homophones and separate evidence", async () => {
  const { variants } = await import("../tools/headwords.mjs");
  const { coverage, variantKeys } = await import("../src/features/vocabulary/coverage.ts");
  const groups = variants(new Map([
    ["いたす",[[1,"いたす","いたす",["致す"]]]],
    ["はし",[[2,"橋","はし",["橋"]],[3,"箸","はし",["箸"]]]],
  ]));
  const words = ["いたす","致す","橋","箸","はし"].map((word,i) =>
    ({ id:word,word,reading:i<2 ? "いたす" : "はし",status:"KNOWN" }));
  const progress = {map:new Map(words.map(w=>[w.id,{listeningDays:2}])),category:()=>""};
  const keys = variantKeys(words,groups);
  const counts = coverage(words,progress,keys);
  assert.equal(counts.estimate,4);
  assert.equal(counts.heard,4);
  assert.equal(counts.states.size,5);
  for (const score of progress.map.values()) score.listeningDays=1;
  assert.equal(coverage(words,progress,keys).heard,0);
});

test("caption groups share marks across scripts and keep ambiguous readings separate", async () => {
  const { coverage, variantKeys, captionWords } = await import("../src/features/vocabulary/coverage.ts");
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const words = [
    {word:"いたす",reading:"いたす",status:"KNOWN",id:"kana"},
    {word:"イタス",reading:"イタス",status:"KNOWN",id:"katakana"},
    {word:"橋",reading:"はし",status:"KNOWN",id:"bridge"},
  ];
  const keys = variantKeys(words,[["いたす","いたす","致す"]]);
  const split = splitter();
  const color = annotator(captionWords(words,undefined,keys));
  const annotate = async text => color(await split(text));
  assert.equal((await annotate("致します"))[0].unknown,false);
  assert.equal((await annotate("はし"))[0].unknown,true);
  assert.equal((await annotate("箸"))[0].unknown,true);
  words.push({word:"致す",reading:"いたす",status:"UNKNOWN",id:"kanji",marked:1});
  const first = coverage(words,undefined,keys);
  assert.equal(first.estimate,1);
  assert.equal(first.states.get("kana"),"未習得");
  assert.equal(first.members.get(first.keys.get("kanji")).length,3);
  words[0].marked=2;
  assert.equal(coverage(words,undefined,keys).states.get("kanji"),"習得済み");
});

test("vocabulary search ranks exact spellings and counts each visible group once", async () => {
  const { indexWords } = await import("../src/features/vocabulary/data.ts");
  const { coverage, variantKeys } = await import("../src/features/vocabulary/coverage.ts");
  const { searchWords } = await import("../src/features/vocabulary/search.ts");
  const words = [
    { id: "kana", word: "いたす", reading: "いたす", status: "UNKNOWN" },
    { id: "kanji", word: "致す", reading: "いたす", status: "UNKNOWN" },
    { id: "bridge", word: "橋", reading: "はし", status: "KNOWN" },
    { id: "chopsticks", word: "箸", reading: "はし", status: "UNKNOWN" },
    { id: "noise", word: "あーー", reading: "", status: "UNKNOWN" },
  ];
  const data = indexWords(words);
  const counts = coverage(words, undefined, variantKeys(words, [["いたす", "いたす", "致す"]]));
  const find = (query, statusFilter = "すべて", terms, own = false) => searchWords({
    data, counts, expressions: new Map(), progress: undefined, query, terms,
    group: "すべての習熟度", statusFilter, sort: "標準", own,
  });
  assert.equal(find("").count, 3);
  assert.deepEqual(find("致す").hits.map(w => w.id), ["kanji"]);
  assert.deepEqual(find("はし", "未習得").hits.map(w => w.id), ["chopsticks"]);
  assert.deepEqual(find("はし", "習得済み").hits.map(w => w.id), ["bridge"]);
  const hit = { surface: "致します", word: { written: "致す", reading: "いたす" }, path: [] };
  const result = find("いたす", "すべて", [hit]);
  assert.deepEqual(result.sentence, [hit]);
  assert.deepEqual(result.hits, []);
  assert.equal(result.count, 1);
  const unowned = { word: { written: "端", reading: "はし" }, path: [] };
  assert.equal(find("はし", "すべて", [unowned]).count, 3);
  const mine = find("itasu", "すべて", [unowned, hit], true);
  assert.equal(mine.sentence, undefined);
  assert.deepEqual(mine.hits.map(w => w.id), ["kanji"]);
  assert.equal(mine.count, 1);
  assert.equal(find("itasu", "習得済み", [hit], true).count, 0);
  assert.equal(find("端", "すべて", [unowned], true).count, 0);
  assert.deepEqual(mine.missing, [unowned]);
  assert.deepEqual(find("itasu", "すべて", [hit], true).missing, []);
  assert.deepEqual(find("itasu", "習得済み", [unowned], true).missing, []);
  assert.deepEqual(find("itasu", "すべて", [unowned]).missing, []);
});

test("vocabulary pages run across every result list and stay within the last page", async () => {
  const { pageOf, pageSlots } = await import("../src/features/vocabulary/search.ts");
  assert.deepEqual(pageOf([3, 60, 40], 1), { page: 1, pages: 3, ranges: [[0, 3], [0, 47], [0, 0]] });
  assert.deepEqual(pageOf([3, 60, 40], 2).ranges, [[50, 3], [47, 60], [0, 37]]);
  assert.deepEqual(pageOf([3, 60, 40], 9), { page: 3, pages: 3, ranges: [[100, 3], [97, 60], [37, 40]] });
  assert.deepEqual(pageOf([0, 0, 0], 2), { page: 1, pages: 1, ranges: [[0, 0], [0, 0], [0, 0]] });
  assert.deepEqual(pageSlots(2, 3), [1, 2, 3]);
  assert.deepEqual(pageSlots(1, 193), [1, 2, 3, 4, 5, undefined, 193]);
  assert.deepEqual(pageSlots(100, 193), [1, undefined, 99, 100, 101, undefined, 193]);
  assert.deepEqual(pageSlots(193, 193), [1, undefined, 189, 190, 191, 192, 193]);
});

test("a dictionary word finds its status by reading, variant spelling or a missing reading", async () => {
  const { wordStates } = await import("../src/features/vocabulary/coverage.ts");
  const words = [
    { id: "a", word: "発行", reading: "はっこう", status: "KNOWN" },
    { id: "b", word: "買う", reading: "", status: "DECK" },
    { id: "c", word: "綺麗", reading: "きれい", status: "UNKNOWN" },
  ];
  const find = wordStates(words, undefined, new Map([["奇麗\nきれい", "v"], ["綺麗\nきれい", "v"]]));
  assert.equal(find("発行", "はっこう"), "習得済み");
  assert.equal(find("買う", "かう"), "学習中");
  assert.equal(find("奇麗", "きれい"), "未習得");
  assert.equal(find("本", "ほん"), undefined);
});
