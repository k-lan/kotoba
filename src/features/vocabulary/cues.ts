import type { Word } from "./data.ts";
import type { Progress } from "./learning.ts";

export type Cue = { start: number; end: number; text: string; raw?: string };
type Token = string | string[];
export type Line = {
  id: string;
  source: string;
  sentence: string;
  startMs: number;
  endMs: number;
  tokens: Token[];
  patterns: string[];
  speaker: string;
  seen?: number;
};

function time(s: string) {
  return s
    .replace(",", ".")
    .split(":")
    .reduce((total, n) => total * 60 + Number(n), 0);
}
export function srt(input: string) {
  const rows: Cue[] = [];
  for (const block of input.replace(/^\uFEFF/, "").split(/\r?\n[ \t]*\r?\n+/)) {
    const parts = block.split(/\r?\n/);
    const at = parts.findIndex((s) => s.includes("-->"));
    const match = parts[at]?.match(/^(\d+:[0-5]\d:[0-5]\d[.,]\d+)\s+-->\s+(\d+:[0-5]\d:[0-5]\d[.,]\d+)/);
    if (!match?.[1] || !match[2]) continue;
    const start = time(match[1]),
      end = time(match[2]);
    const text = parts
      .slice(at + 1)
      .join("\n")
      .trim();
    if (text && end > start) rows.push({ start, end, text, raw: block });
  }
  if (!rows.length || rows.length > 3000) throw new Error("字幕は1〜3,000件まで読み込めます。");
  return rows;
}

const constructions = [
  "わけではない",
  "わけじゃない",
  "わけがない",
  "わけにはいかない",
  "かもしれない",
  "に違いない",
  "に決まっている",
  "ことになっている",
  "ことになる",
  "ことにする",
  "ようになる",
  "ようにする",
  "なければならない",
  "なくてはいけない",
  "てもいい",
  "てしまう",
  "ている",
  "ておく",
  "てみる",
  "ということ",
  "というのは",
  "といえば",
  "というより",
  "にとって",
  "について",
  "に対して",
  "として",
  "のに",
  "ばかり",
  "どころか",
  "それにしても",
  "にもかかわらず",
  "はずだ",
  "しかない",
  "とは限らない",
];
const label = /^[ \t]*（([^（）\n]{1,32})）/gmu;
const reading = /(?<=[一-龯々])\([ぁ-ゖァ-ヺー]+\)/gu;

function speakerNames(cues: Cue[]) {
  const names = new Set<string>();
  for (const cue of cues) {
    for (const match of cue.text.matchAll(label)) {
      const name = match[1] ?? "";
      for (const part of [name.replace(reading, ""), name.split("(")[0] ?? ""]) {
        if (/^[一-龯々]{2,8}$/.test(part)) names.add(part);
      }
    }
  }
  for (const full of [...names])
    for (const short of names) {
      if (full.length >= short.length + 2 && full.endsWith(short)) names.add(full.slice(0, -short.length));
    }
  return [...names].sort((a, b) => b.length - a.length);
}

export function analyzer(words: Word[], forms: string[][] = [], names: string[] = []) {
  const entries = new Map<string, string[] | null>();
  const put = (key: string, item: string[]) => {
    const old = entries.get(key);
    if (old === undefined) entries.set(key, item);
    else if (old && (old[1] !== item[1] || old[5] !== item[5])) entries.set(key, null);
  };
  for (const w of words) put(w.word, [w.word, w.reading, "", "", "", w.word]);
  for (const [surface, lemma, reading] of forms)
    if (surface && lemma && reading && !entries.has(surface))
      put(surface, [surface, reading, "", "", "", lemma]);
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const parts = names.length ? new RegExp("(" + names.join("|") + ")", "u") : undefined;
  const proper = new Set(names);
  return (cue: Cue, source: string, index: number) => {
    const original = cue.text;
    const text = original
      .replace(/<[^>]*>|\{\\[^}]*\}/g, "")
      .replace(reading, "")
      .trim();
    const speakers = Array.from(text.matchAll(label), (m) => m[1] ?? "");
    const speaker = speakers.join("・");
    const dialogue = text.replace(label, "").replace(/\s+/g, "");
    const sentence = dialogue || text || original;
    const pieces = (parts ? dialogue.split(parts) : [dialogue]).flatMap((segment) =>
      proper.has(segment)
        ? [{ segment, isWordLike: false, proper: true }]
        : Array.from(segmenter.segment(segment), (item) => ({
            segment: item.segment,
            isWordLike: item.isWordLike ?? false,
            proper: false,
          })),
    );
    const tokens: Token[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const part = pieces[i];
      if (!part) continue;
      if (part.proper) {
        tokens.push(part.segment);
        continue;
      }
      let best: Token = part.segment;
      let end = i,
        span = "";
      for (let j = i; j < Math.min(pieces.length, i + 9); j++) {
        if (pieces[j]?.proper) break;
        span += pieces[j]?.segment ?? "";
        const item = entries.get(span);
        if (item) {
          best = item;
          end = j;
        }
      }
      if (typeof best === "string" && part.isWordLike && /[一-龯々ぁ-ゖァ-ヺ]/u.test(best)) best = [best];
      tokens.push(best);
      i = end;
    }
    return {
      kind: "context",
      id: source + ":" + index,
      source,
      cue: index,
      original,
      raw: cue.raw,
      startMs: Math.round(cue.start * 1000),
      endMs: Math.round(cue.end * 1000),
      speaker,
      speakers,
      sentence,
      tokens,
      patterns: constructions.filter((p) => sentence.includes(p)),
      analysisVersion: "ja-1",
    };
  };
}

export async function timeline(cues: Cue[], words: Word[], forms: string[][]) {
  const bytes = new TextEncoder().encode(JSON.stringify(cues));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const source = "ja-1-" + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const analyze = analyzer(words, forms, speakerNames(cues));
  return cues.map((cue, i) => analyze(cue, source, i));
}

export function batches(rows: object[]) {
  const result: object[][] = [];
  let group: object[] = [],
    bytes = 2;
  for (const row of rows) {
    const size = new TextEncoder().encode(JSON.stringify(row)).length + 1;
    if (size > 64000) throw new Error("字幕が長すぎます");
    if (bytes + size > 64000 || group.length >= 50) {
      result.push(group);
      group = [];
      bytes = 2;
    }
    bytes += size;
    group.push(row);
  }
  if (group.length) result.push(group);
  return result;
}

export function recommendations(lines: Line[], words: Word[], progress: Progress) {
  const vocab = new Map(words.map((w) => [w.word + "\t" + w.reading, w]));
  const spellings = new Set(words.map((w) => w.word));
  const frequency = new Map<string, number>();
  const annotated = lines.map((line) => {
    const candidates = new Map<string, number>();
    for (const token of line.tokens) {
      if (typeof token === "string" || !token[0]) continue;
      const term = token[5] || token[0];
      const w = vocab.get(term + "\t" + (token[1] ?? ""));
      if (w?.status === "IGNORED" || (!w && spellings.has(term))) continue;
      const category = w && progress.category(w.id);
      if (category === "苦手" || category === "要確認") candidates.set(term, 3);
      else if (
        (w?.status === "UNKNOWN" || (!w && term.length >= 2)) &&
        (/[一-龯々]/.test(term) || /[ァ-ヺ]{2}/.test(term) || term.length >= 3)
      )
        candidates.set(term, 1);
    }
    for (const term of candidates.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    return { line, candidates };
  });
  return annotated.map(({ line, candidates }) => {
    const target = candidates.keys().next().value ?? "";
    const repeats = frequency.get(target) ?? 0;
    const score =
      candidates.size === 1 && line.sentence.length >= 5 && line.sentence.length <= 50
        ? (candidates.get(target) ?? 0) * 10 + Math.min(8, repeats) + (line.patterns.length ? 1 : 0)
        : 0;
    return { line, score, target, repeats };
  });
}
