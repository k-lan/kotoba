import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { kana } from "../src/contracts.ts";
import { headwords } from "./headwords.mjs";
import { affixes, japanese, numeric, skippedWords } from "./frequency.mjs";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node tools/words.mjs <folder with cejc.tsv, youtube.csv, drama.csv, anime.csv, nonfiction.csv and kanjidic2.xml.gz>");
const text = name => readFileSync(join(folder, name), "utf8");
const absent = 40000;
const kanji = /[一-龯々]/;

function ranks(name) {
  const found = new Map();
  for (const line of text(name).split("\n").slice(1)) {
    const [word, reading, rank] = line.trim().split(",");
    if (!word || !reading || !Number(rank)) continue;
    const key = word + "\t" + kana(reading);
    if (!found.has(key)) found.set(key, Number(rank));
  }
  return found;
}

const voiced = { か: "が", き: "ぎ", く: "ぐ", け: "げ", こ: "ご", さ: "ざ", し: "じ", す: "ず", せ: "ぜ", そ: "ぞ", た: "だ", ち: "ぢじ", つ: "づず", て: "で", と: "ど", は: "ばぱ", ひ: "びぴ", ふ: "ぶぷ", へ: "べぺ", ほ: "ぼぽ" };
const readings = new Map(gunzipSync(readFileSync(join(folder, "kanjidic2.xml.gz"))).toString().split("<character>").slice(1).map(block => {
  const forms = new Map();
  for (const [, type, value] of block.matchAll(/r_type="(ja_on|ja_kun)"[^>]*>([^<]+)</g)) {
    const base = kana(value.replace(/-/g, "").split(".")[0]);
    const full = kana(value.replace(/[-.]/g, ""));
    for (const form of type === "ja_kun" ? [base, full] : [base]) {
      const add = shape => { if (!forms.has(shape)) forms.set(shape, base); };
      add(form);
      for (const first of voiced[form[0]] ?? "") add(first + form.slice(1));
      if (/[くつきち]$/.test(form) && form.length > 1) for (const shape of [form, ...Array.from(voiced[form[0]] ?? "", first => first + form.slice(1))]) add(shape.slice(0, -1) + "っ");
    }
  }
  return [block.match(/<literal>(.)/u)[1], forms];
}));

function split(word, reading) {
  if (!word) return reading ? undefined : [];
  const first = word[0];
  if (!kanji.test(first)) {
    const rest = kana(first) === reading[0] && split(word.slice(1), reading.slice(1));
    return rest || undefined;
  }
  const source = first === "々" ? undefined : readings.get(first);
  for (const [shape, base] of [...source ?? []].sort((a, b) => b[0].length - a[0].length)) {
    if (!reading.startsWith(shape)) continue;
    const rest = split(word.slice(1), reading.slice(shape.length));
    if (rest) return [first + base, ...rest];
  }
}

const parts = (word, reading) => kanji.test(word) ? [...new Set(split(word, kana(reading)) ?? [word])] : [];

const tags = Object.assign(Object.create(null), ...readdirSync("node_modules/@langle/ja/entries")
  .map(name => JSON.parse(readFileSync("node_modules/@langle/ja/entries/" + name, "utf8"))));
const common = new Map(JSON.parse(readFileSync("node_modules/@langle/ja/freq.json", "utf8")).map((word, i) => [word, i]));
const skipped = skippedWords();
const unsuitable = new Set(["int", "exp", "prt"]);
const entries = new Map();
const pages = [...await headwords()].filter(([name]) => /^\d+$/.test(String(name)));
for (const [, json] of pages) for (const entry of JSON.parse(json).entries) {
  for (const form of [entry[1], ...entry[3]]) for (const key of [form + "\t" + kana(entry[2]), form]) {
    const best = entries.get(key);
    if (!best || (entry[5] - best[5] || best[7] - entry[7]) > 0) entries.set(key, entry);
  }
}

const lists = { youtube: 2, drama: 1.5, anime: 1, nonfiction: 0.5 };
const ranked = new Map();
function place(name, entry, rank, form) {
  const found = ranked.get(entry[0]) ?? { entry, ranks: {}, form: entry[1] };
  if (form && !(found.best <= rank)) Object.assign(found, { form, best: rank });
  found.ranks[name] = Math.min(found.ranks[name] ?? Infinity, rank);
  ranked.set(entry[0], found);
}
for (const name of Object.keys(lists)) for (const [key, rank] of ranks(name + ".csv")) if (entries.has(key)) place(name, entries.get(key), rank, key.split("\t")[0]);

const [header, ...rows] = text("cejc.tsv").split("\n").map(line => line.split("\t"));
const column = name => header.indexOf(name);
const content = /^(名詞|動詞|形容詞|副詞|形状詞|代名詞|連体詞|接続詞)/;
let position = 0;
for (const row of rows.sort((a, b) => b[column("frequency")] - a[column("frequency")])) {
  const kind = row[column("品詞")] ?? "";
  if (!content.test(kind) || /固有名詞|数詞|助動詞語幹|フィラー/.test(kind)) continue;
  position++;
  const word = row[column("語彙素")].split("-")[0];
  const entry = entries.get(word + "\t" + kana(row[column("語彙素読み")]));
  if (entry) place("conversation", entry, position);
}

const weights = { conversation: 3, ...lists };
const average = (ranks, names) => Math.exp(names.reduce((sum, name) => sum + weights[name] * Math.log(Math.min(ranks[name] ?? Infinity, absent)), 0) /
  names.reduce((sum, name) => sum + weights[name], 0));

function row({ entry, ranks, form: usual }) {
  const forms = [...new Set([entry[1], ...entry[3]])];
  const word = forms.reduce((best, form) => (common.get(form) ?? Infinity) < (common.get(best) ?? Infinity) ? form : best, usual);
  const kinds = tags[word]?.[3] ?? [];
  const chatty = ranks.conversation <= 10000;
  const everywhere = Object.keys(ranks).length === 5 || kinds.includes("adj-i");
  if (!common.has(word) && !chatty && !everywhere || [word, ...forms].some(form => skipped.has(form)) || numeric.test(word) || !japanese.test(word)) return [];
  if (!kinds.length && !chatty || !kinds.includes("adj-i") && kinds.some(kind => unsuitable.has(kind)) || word.length === 1 && kinds.some(kind => affixes.has(kind))) return [];
  const heard = average(ranks, ["youtube", "drama", "anime"]);
  const ratio = heard / (ranks.nonfiction ?? absent);
  const talk = ranks.conversation ?? Infinity;
  const written = heard > 4000 && ratio >= 4.5 && talk > 7500 || heard > 12000 && ratio >= 3 && talk > 10000;
  return [{ score: average(ranks, Object.keys(weights)), fields: [word, entry[2], entry[6], forms.filter(form => form !== word), parts(entry[1], entry[2]), Number(written)] }];
}

const words = [...ranked.values()].filter(({ ranks }) => Object.keys(ranks).length > 1).flatMap(row).sort((a, b) => a.score - b.score).slice(0, 15000);
writeFileSync(join(folder, "words.json"), JSON.stringify({ words: words.map(word => word.fields) }));
console.log(words.length + " words");
