import {
  allWords,
  foldKana,
  findByMeaning,
  findInflected,
  loadCommonWords,
  readText,
  wordsWithKanji,
  type Word as JishoWord,
} from "@johnmorrisdotca/jisho/words";
import { loadEntry, referenceOf } from "@johnmorrisdotca/jisho/entries";
import { loadAsset, segmenter } from "../../contracts.ts";
import { distinct } from "./data.ts";
import { loadExamples } from "@johnmorrisdotca/jisho/examples";

export type Word = Pick<JishoWord, "id" | "written" | "reading" | "forms" | "kinds" | "common" | "meaning"> & Partial<Pick<JishoWord, "senses">>;
export { referenceOf };
export type Hit = { word: Word; path: readonly string[]; surface?: string };
const options = { mode: "unfiltered", limit: 20 } satisfies Parameters<typeof findByMeaning>[1];

export const unique = (hits: Hit[]) => distinct(hits, ({ word }) => word.id + "/" + word.reading);

async function exact(query: string): Promise<Hit[]> {
  const obligation = query.replace(/(なきゃ|なくちゃ)$/, "ない");
  const [matches, english, contracted] = await Promise.all([
    findInflected(query, { ...options, romaji: true }),
    /[a-z]/i.test(query) ? findByMeaning(query, options) : [],
    obligation !== query ? findInflected(obligation, options) : [],
  ]);
  const short = contracted
    .filter((hit) => hit.path.includes("negative"))
    .map((hit) => ({
      word: hit.word,
      path: [...hit.path, "contracted conditional"],
    }));
  const meanings = english.map((word) => ({ word, path: [] }));
  const direct = (word: JishoWord) =>
    word.senses[0]?.glosses[0]?.toLowerCase().replace(/^to /, "") === query.toLowerCase();
  return unique([...meanings.filter((h) => direct(h.word)), ...matches, ...short, ...meanings]);
}

function separateParticles(text: string) {
  return Array.from(segmenter.segment(text), ({ segment, index }) =>
    index > 0 && index + segment.length < text.length && /^[をがはにへとでのも]$/.test(segment)
      ? " " + segment + " "
      : segment,
  ).join("");
}

async function readPart(text: string): Promise<Hit[]> {
  if (/^[ぁ-ゖ]{2,}$|(?:なきゃ|なくちゃ)$/.test(text)) {
    const [hit] = await exact(text);
    if (hit) return [{ ...hit, surface: text }];
  }
  const { tokens } = await readText(text, options);
  return tokens.flatMap(({ word, text, path }) => (word ? [{ word, path, surface: text }] : []));
}

async function everyday(text: string) {
  const page = await loadAsset<{ words: Record<string, [string, string]> }>("dict/" + (text.charCodeAt(0) % 128)).catch(() => undefined);
  return page && Object.hasOwn(page.words, text) ? page.words[text] : undefined;
}

export async function findWord(text: string, reading = ""): Promise<Pick<Word, "written" | "reading" | "meaning"> | null> {
  const query = text.normalize("NFKC").trim();
  const hits = query ? await exact(query) : [];
  const words = hits.map(({ word }) => word);
  const [first] = words;
  if (!first) return null;
  const spoken = words.filter((word) => foldKana(word.reading) === foldKana(reading));
  if (spoken.length === 1 || words.length === 1 || (!reading && first.kinds.includes("k"))) return spoken[0] ?? first;
  const term = hits[0]?.path.length ? first.written : query;
  const usual = await everyday(term);
  if (!usual) return spoken[0] ?? first;
  const [sound, meaning] = usual;
  if (reading && foldKana(sound) !== foldKana(reading)) return spoken[0] ?? first;
  const [gloss = ""] = meaning.split(";");
  const match = words.find((word) => foldKana(word.reading) === foldKana(sound) && word.meaning.startsWith(gloss));
  if (!match) return { written: term, reading: sound, meaning };
  return first.common && !match.common ? first : match;
}

export async function search(text: string): Promise<Hit[]> {
  const query = text.normalize("NFKC").trim();
  if (!query || query.length > 100) return [];
  const matches = await exact(query);
  if (!/[ぁ-ヿ\p{Script=Han}]/u.test(query) || query.length < 2) return matches;
  if (matches.length && !/\p{Script=Han}/u.test(query)) return matches;
  const spaced = separateParticles(query);
  if (matches.length && spaced === query) return matches;
  const chunks = spaced.split(/[\s\p{P}]+/u).filter(Boolean);
  const parts = (await Promise.all(chunks.map(readPart))).flat();
  if (parts.length < 2 && chunks.length === 1 && chunks[0] === query) return matches;
  return unique([...matches, ...parts]);
}

type Headword = [number, string, string, string[], string, boolean, string, number];
export function pageFor(text: string) {
  return text ? foldKana(text.normalize("NFKC")).charCodeAt(0) % 256 : -1;
}

export const loadPage = async (n: number) => (await loadAsset<{ entries: Headword[] }>("heads/" + n)).entries;
export const initials = () => loadAsset<string[]>("heads/initials");

export function prefixes(rows: Headword[], text: string, byReading = false): Hit[] {
  const key = foldKana(text.normalize("NFKC"));
  const matches: Hit[] = [];
  for (const [id, written, reading, forms, kinds, common, meaning] of rows) {
    const spelling = byReading
      ? undefined
      : forms.find((form) => foldKana(form.normalize("NFKC")).startsWith(key));
    if (spelling || foldKana(reading.normalize("NFKC")).startsWith(key)) {
      matches.push({
        word: { id, written: spelling ?? written, reading, forms, kinds, common, meaning },
        path: [],
      });
    }
  }
  return byReading ? matches.sort((a, b) => a.word.reading.localeCompare(b.word.reading, "ja")) : matches;
}

export async function commonWords() {
  return allWords(await loadCommonWords(options));
}

export async function related(word: Word) {
  const kanji = [...new Set(word.written.match(/\p{Script=Han}/gu))].slice(0, 3);
  const groups = await Promise.all(kanji.map((k) => wordsWithKanji(k, { ...options, limit: 7 })));
  return unique(
    groups
      .flat()
      .filter((w) => w.id !== word.id)
      .map((w) => ({ word: w, path: [] })),
  );
}

export async function definition(id: number) {
  const [entry, examples] = await Promise.all([loadEntry(id, options), loadExamples(id, options)]);
  return { entry, examples };
}

export { exampleCredit } from "@johnmorrisdotca/jisho/examples";

const godan = new Map([
  ["う", ["い", "わ", "って"]],
  ["つ", ["ち", "た", "って"]],
  ["る", ["り", "ら", "って"]],
  ["ぶ", ["び", "ば", "んで"]],
  ["む", ["み", "ま", "んで"]],
  ["ぬ", ["に", "な", "んで"]],
  ["く", ["き", "か", "いて"]],
  ["ぐ", ["ぎ", "が", "いで"]],
  ["す", ["し", "さ", "して"]],
]);

function stems({ written: term, kinds, reading }: Word) {
  const base = term.slice(0, -1);
  if (kinds.includes("s")) {
    const stem = term.replace(/する$/, "") + "し";
    return { stem, negative: stem, te: stem + "て" };
  }
  if (kinds.includes("k")) {
    const stem = term === "くる" ? "き" : base;
    return { stem, negative: term === "くる" ? "こ" : base, te: stem + "て" };
  }
  if (kinds.includes("i") && term.endsWith("る")) return { stem: base, negative: base, te: base + "て" };
  const endings = godan.get(term.slice(-1));
  if (!kinds.includes("g") || !endings) return;
  const te = /行く$/.test(term) || term === "いく" ? "って" : endings[2];
  return { stem: base + endings[0], negative: reading === "ある" ? "" : base + endings[1], te: base + te };
}

export function forms(word: Word): [string, string][] {
  const parts = stems(word);
  if (!parts) {
    if (word.kinds.includes("a") && word.written.endsWith("い")) {
      const stem = word.written === "いい" ? "よ" : word.written.slice(0, -1);
      return [
        ["過去", stem + "かった"],
        ["否定", stem + "くない"],
        ["て形", stem + "くて"],
      ];
    }
    if (word.kinds.includes("n"))
      return [
        ["過去", word.written + "だった"],
        [word.written + "ではない", word.written + "じゃない"],
      ];
    return [];
  }
  const { stem, negative, te } = parts;
  const base = te.slice(0, -1);
  const voiced = te.endsWith("で");
  return [
    ["丁寧", stem + "ます"],
    ["否定", negative + "ない"],
    ["て形", te],
    ["過去", base + (voiced ? "だ" : "た")],
    [te + "いる", te + "る"],
    [te + "しまう", base + (voiced ? "じゃう" : "ちゃう")],
    [te + "おく", base + (voiced ? "どく" : "とく")],
    [negative + "なければ", negative + "なきゃ"],
  ];
}
