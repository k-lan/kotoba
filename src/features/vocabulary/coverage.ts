import { hidden, normalize, type Word } from "./data.ts";
import type { Progress } from "./learning.ts";

function spelling(word: Word) {
  return normalize(word.word.trim()) + "\n" + normalize(word.reading.trim() || word.word.trim());
}

export function variantKeys(words: Word[], groups: [string, ...string[]][]) {
  const keys = new Map<string, string>();
  const readings = new Set(words.map(word => normalize(word.reading || word.word)));
  for (const row of groups) {
    const reading = row[0];
    if (!readings.has(reading)) continue;
    const key = row[1] + "\n" + reading;
    for (let i = 1; i < row.length; i++) keys.set(row[i] + "\n" + reading, key);
  }
  return keys;
}

export function coverage(words: Word[], progress: Progress | undefined, variants?: Map<string,string>) {
  const states = new Map<string,string>();
  const listening = new Set<string>();
  const keys = new Map<string,string>();
  const members = new Map<string,Word[]>();
  let heard = 0;
  let estimate = 0;
  let overlaps = 0;
  for (const word of words) {
    if (hidden(word)) continue;
    const exact = spelling(word);
    const key = variants?.get(exact) ?? exact;
    keys.set(word.id,key);
    const group = members.get(key) ?? [];
    group.push(word);
    members.set(key,group);
  }
  for (const group of members.values()) {
    let marked = 0;
    let level = 0;
    let knownRows = 0;
    let confirmed = false;
    for (const word of group) {
      const score = progress?.map.get(word.id);
      const heardWord = (score?.listeningDays ?? 0) >= 2;
      if (heardWord) {
        listening.add(word.id);
        confirmed = true;
      }
      const known = heardWord || progress?.category(word.id) === "安定" ||
        (word.status.toUpperCase() === "KNOWN" && !score?.misses && !score?.hard);
      if (known) knownRows++;
      const value = known ? 2 : score || word.status.toUpperCase() === "DECK" ? 1 : 0;
      const order = word.marked ?? 0;
      if (order > marked || (order === marked && value > level)) {
        marked = order;
        level = value;
      }
    }
    if (confirmed) heard++;
    if (level === 2) estimate++;
    overlaps += Math.max(0,knownRows-1);
    for (const word of group) states.set(word.id, level === 2 ? "習得済み" : level === 1 ? "学習中" : "未習得");
  }
  return { states, listening, keys, members, overlaps, heard, estimate };
}

export function captionWords(words: Word[], progress: Progress | undefined, variants?: Map<string,string>) {
  const { states, members } = coverage(words, progress, variants);
  const result = words.map(word => {
    const state = states.get(word.id);
    if (!state) return word;
    const status = state === "習得済み" ? "KNOWN" : state === "学習中" ? "DECK" : "UNKNOWN";
    return { ...word, status, reading: variants ? "" : word.reading };
  });
  if (variants) {
    const existing = new Set(words.map(word => normalize(word.word)));
    for (const [alias, key] of variants) {
      const member = members.get(key)?.[0];
      if (!member) continue;
      const word = alias.split("\n")[0];
      if (!word || existing.has(word)) continue;
      const state = states.get(member.id);
      if (state === "習得済み" || state === "学習中") result.push({ id: member.id, word, reading:"", status:"KNOWN" });
    }
  }
  return result;
}
