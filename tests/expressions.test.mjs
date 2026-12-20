import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { database } from "./database.mjs";
import { expressions } from "../worker/expressions.ts";
import { translationModel } from "../worker/translate.ts";
import { directory, key } from "../src/features/vocabulary/directory.ts";

const entry = {id:"a",english:"It might rain.",context:"Texting a friend",notes:"雨かな。"};
const rain = {word:"雨",reading:"あめ",meaning:"rain"};
const result = {
  casual:{ja:"雨が降るかも。",nuance:"Casual prediction."},
  polite:{ja:"雨が降るかもしれません。",nuance:"Polite prediction."},
  alternative:{ja:"雨が降るかもしれないね。",nuance:"Softer, invites agreement."},
  terms:[rain,{word:"降る",reading:"ふる",meaning:"to fall"}],
};

function setup(t) {
  const db = database();
  t.after(() => db.sql.close());
  const migration = readFileSync("migrations/0011_expressions.sql","utf8");
  db.sql.exec(migration);
  db.sql.exec(migration);
  return async (action,fields={},model) => expressions(db,new Request("http://localhost/api/expressions",{
    method:"POST",body:JSON.stringify({action,...fields}),
  }),model);
}

function mockClaude(t,output) {
  const requests = [];
  t.mock.method(globalThis,"fetch",async (url,init) => {
    requests.push({url,body:JSON.parse(init.body)});
    return Response.json({
      type:"message",id:"msg_example",role:"assistant",model:"claude-opus-5-5",
      content:[{type:"text",text:JSON.stringify(output)}],stop_reason:"end_turn",
      usage:{input_tokens:100,output_tokens:120},
    });
  });
  return requests;
}

test("save first, translate only the chosen note with Claude, then remember the result and productive gap",async t => {
  const api = setup(t);
  const requests = mockClaude(t,result);
  const model = translationModel({ANTHROPIC_API_KEY:"synthetic"});
  assert.equal(translationModel({}),undefined);
  assert.equal(translationModel({ANTHROPIC_API_KEY:"synthetic",ANTHROPIC_MODEL:"other"}).modelId,"other");
  await api("save",{entries:[{...entry,id:"b",english:"Other private text"},entry]},model);
  assert.equal(requests.length,0);
  assert.equal((await api("generate",{id:"a"})).status,503);
  const response = await api("generate",{id:"a"},model);
  assert.equal(response.status,200);
  const alternatives = (await response.json()).alternatives;
  assert.deepEqual(alternatives,["casual","polite","alternative"].map(style => ({style,...result[style]})));
  const [{body,url}] = requests;
  assert.equal(url,"https://api.anthropic.com/v1/messages");
  assert.equal(body.model,"claude-opus-5-5");
  assert.equal(body.output_config.format.type,"json_schema");
  const prompt = body.messages[0].content;
  assert.deepEqual(JSON.parse(typeof prompt === "string" ? prompt : prompt[0].text),{
    english:entry.english,context:entry.context,notes:entry.notes,
  });
  assert.equal((await api("generate",{id:"a"},model)).status,409);
  assert.equal(requests.length,1);
  assert.equal((await api("focus",{id:"a",index:4,focus:true})).status,409);
  assert.equal((await api("focus",{id:"a",index:0,focus:true})).status,204);
  const list = async () => (await api("list")).json();
  const [first,second] = await list();
  assert.equal(first.notes,entry.notes);
  assert.deepEqual(first.suggestions.alternatives,alternatives);
  assert.equal(first.suggestions.terms[0].focus,true);
  assert.equal(second.suggestions,null);
  await api("focus",{id:"a",index:0,focus:false});
  assert.equal((await list())[0].suggestions.terms[0].focus,false);
  await api("delete",{id:"a"});
  assert.deepEqual(await list(),[second]);
});

test("import is idempotent and validates the entire batch before writing",async t => {
  const api = setup(t);
  const alternatives = [result.casual,result.polite];
  const entries = [{...entry,suggestions:{alternatives,terms:result.terms}}];
  for (const english of [" ",null,"x".repeat(1501)]) {
    assert.equal((await api("save",{entries:[...entries,{...entry,id:"b",english}]})).status,400);
  }
  assert.deepEqual(await (await api("list")).json(),[]);
  for (const added of [1,0]) assert.deepEqual(await (await api("save",{entries})).json(),{added});
  const rows = await (await api("list")).json();
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].suggestions.alternatives,alternatives);
});

test("the model must supply both registers even when texting a friend",async t => {
  const api = setup(t);
  const incomplete = {...result};
  mockClaude(t,incomplete);
  for (const style of ["casual","polite"]) {
    delete incomplete[style];
    await api("save",{entries:[{...entry,id:style}]});
    const response = await api("generate",{id:style},translationModel({ANTHROPIC_API_KEY:"synthetic"}));
    assert.equal(response.status,502);
    incomplete[style] = result[style];
  }
});

test("invalid model output never replaces a note or prevents retry",async t => {
  const api = setup(t);
  const requests = mockClaude(t,{...result,polite:result.casual});
  await api("save",{entries:[entry]});
  for (let i=0;i<2;i++) {
    const response = await api("generate",{id:"a"},translationModel({ANTHROPIC_API_KEY:"synthetic"}));
    assert.equal(response.status,502);
    assert.equal(await response.text(),"");
  }
  assert.equal(requests.length,2);
  const [row] = await (await api("list")).json();
  assert.equal(row.english,entry.english);
  assert.equal(row.suggestions,null);
});

test("rank marked gaps before frequency and distinguish readings without changing vocabulary",() => {
  const words = [{word:"雨",reading:"アメ",status:"KNOWN"},{word:"朝",reading:"あさ",status:"IGNORED"}];
  const repeated = {word:"今日",reading:"きょう",meaning:"today"};
  const other = {...repeated,reading:"こんにち"};
  const row = (...terms) => ({suggestions:{terms}});
  const entries = [row(rain,words[1],repeated,repeated,other),row(repeated,rain)];
  const base = new Map(words.map(word => [key(word),word]));
  const before = directory(base,entries);
  assert.deepEqual(before.candidates.map(c => c.count),[2,1]);
  assert.equal(before.terms.get(key(rain)).status,"KNOWN");
  const after = directory(base,[...entries,row({...rain,focus:true},{...rain,focus:true})]);
  assert.equal(after.candidates[0].marked,1);
  assert.equal(after.candidates[0].count,3);
  assert.equal(words[0].count,undefined);
});
