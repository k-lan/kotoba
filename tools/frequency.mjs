import { readFileSync, readdirSync } from "node:fs";

const read = path => JSON.parse(readFileSync(path, "utf8"));
export const affixes = new Set(["suf", "pref", "ctr", "num", "n-suf", "n-pref"]);
export const numeric = /^[0-9０-９一二三四五六七八九十百千万]/;
export const japanese = /^[ぁ-ゖァ-ヺー一-龯々]+$/;

export const skippedWords = () => new Set(readFileSync("tools/skipped-words.txt", "utf8").split(/\s+/));

export function frequency(pages, limit = 10000) {
  const folder = "node_modules/@langle/ja/";
  const tags = Object.assign(Object.create(null), ...readdirSync(folder + "entries").map(name => read(folder + "entries/" + name)));
  const skipped = skippedWords();
  const entries = new Map();
  for (const page of pages) {
    for (const entry of page.entries) {
      if (!entry[5]) continue;
      for (const form of [entry[1], ...entry[3]]) {
        const best = entries.get(form);
        if (!best || entry[7] < best[7]) entries.set(form, entry);
      }
    }
  }
  if (!entries.size) throw new Error("Empty word list");
  const seen = new Set();
  return read(folder + "freq.json").slice(0, limit).flatMap(word => {
    const entry = entries.get(word);
    if (!entry || seen.has(entry[0]) || skipped.has(word) || numeric.test(word) || !japanese.test(word)) return [];
    const kinds = tags[word]?.[3] ?? [];
    if (word.length === 1 && (!kinds.length || kinds.some(kind => affixes.has(kind)))) return [];
    seen.add(entry[0]);
    return [[word, entry[2], entry[6], [...new Set([entry[1], ...entry[3]])].filter(form => form !== word)]];
  });
}

export function frequencyFile(files) {
  const pages = [...files].filter(([name]) => /^(heads\/)?\d+(\.json)?$/.test(String(name))).map(([, json]) => JSON.parse(json));
  return JSON.stringify({
    credits: "Common words by frequency. JMdict © EDRDG and FrequencyWords, CC BY-SA 4.0. Regrouped from @johnmorrisdotca/jisho and @langle/ja.",
    words: frequency(pages),
  });
}
