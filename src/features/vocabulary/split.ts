import { readText } from "@johnmorrisdotca/jisho/words";
import type { Token } from "../../contracts.ts";

type Piece = { text: string; lemma: string; word: boolean };
type Stems = Record<string, string>;
const options = { mode: "unfiltered" } satisfies Parameters<typeof readText>[1];
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const spoken: [string, string][] = [
  ["な(?:きゃ|くちゃ)", "ない"],
  ["(?<=[てで])らんない", "られない"],
  ["(?<=[\\p{Script=Han}][か]?)んない", "らない"],
  ["(?<=て|んで)ん(?=の|だ|じゃ|で)", "いる"],
  ["(?<=\\p{Script=Han}[ぁ-ゖ]?[らわかさたなばまきけせべめれえ]|(?<!そし)て|んで|[もはを]し)ね[えぇ]", "ない"],
  ["すげ[えぇー]", "すごい"],
  ["やべ[えぇー]", "やばい"],
  ["うるせ[えぇー]", "うるさい"],
];
const clusters = new RegExp(spoken.map(([pattern], i) => "(?<s" + i + ">" + pattern + ")").join("|") +
  "|\\P{M}[\\p{M}\\uFF9E\\uFF9F]*|\\p{M}", "gsu");
const invisible = /[\p{Cc}\p{Cf}\p{M}\u115F\u1160\u3164\uFFA0]/u;
const han = /^[\p{Script=Han}々]+$/u;

function plain(text: string) {
  let value = "";
  const origins: number[] = [];
  for (const { 0: cluster, index, groups } of text.matchAll(clusters)) {
    const rule = spoken.findIndex((_, i) => groups?.["s" + i] !== undefined);
    const normal = cluster.normalize("NFKC");
    const clean = spoken[rule]?.[1] ?? (/^\s$/u.test(cluster) ? " " : invisible.test(normal) ? "" : normal);
    for (let i = 0; i < clean.length; i++) origins.push(index);
    value += clean;
  }
  return { value, origins };
}

const imperative = new Map(Array.from("えけげせてねべめれ", (end, i) => [end, ["いう", "きく", "ぎぐ", "しす", "ちつ", "にぬ", "びぶ", "みむ", "りる"][i]]));

function command(text: string, stems: Stems): string | undefined {
  const stem = text.slice(0, -1);
  const last = text.at(-1) ?? "";
  if (last === "ろ" && stems[stem] === stem + "る") return stem + "る";
  const [polite, plainEnd] = imperative.get(last) ?? "";
  return /^\p{Script=Han}.$/u.test(text) && polite && stems[stem + polite] === stem + plainEnd ? stem + plainEnd : undefined;
}

function correct(pieces: Piece[], stems: Stems) {
  return pieces.flatMap((piece, i): Piece[] => {
    const { text, lemma, word } = piece;
    const before = pieces[i - 1]?.text ?? "";
    const after = pieces[i + 1]?.text ?? "";
    if (lemma === "になう" && /^になっ/.test(text))
      return [{ text: "に", lemma: "に", word }, { text: text.slice(1), lemma: "なる", word }];
    if (lemma === "行う" && /^行っ/.test(text) && before !== "を") return [{ text, lemma: "行く", word }];
    if (lemma === "いる" && /^いっ/.test(text)) return [{ text, lemma: /(?:と|って|そう|なんて)$/.test(before) ? "いう" : "いく", word }];
    if (text === "しろ" && before !== "お") return [{ text, lemma: "する", word }];
    if (word && lemma === text && /^\p{Script=Han}.*[ぁ-ゖ]$/u.test(text)) {
      const verb = stems[text];
      if (verb && (after === "、" || after === "に" && /^[行来い]/.test(pieces[i + 2]?.text ?? ""))) return [{ text, lemma: verb, word }];
      const order = !verb && command(text, stems);
      if (order) return [{ text, lemma: order, word }];
    }
    return [piece];
  });
}

function joinStems(pieces: Piece[], stems: Stems) {
  const result: Piece[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const first = pieces[i];
    if (!first) continue;
    let best = first;
    let text = first.text;
    let end = i;
    const kanji = /^[\p{Script=Han}々]/u.test(text);
    if (first.word && first.lemma !== text && /[てで]$/.test(text) && pieces[i + 1]?.text === "ろ") {
      best = { ...first, text: text + "ろ" };
      end = i + 1;
    } else if (first.word && first.lemma === text) {
      for (let j = i + 1; j < Math.min(pieces.length, i + 4); j++) {
        const next = pieces[j];
        if (!next?.word) break;
        text += next.text;
        const lemma = kanji && /[ぁ-ゖ]$/.test(text) && stems[text] || text.length > 2 && text.endsWith("ろ") && command(text, stems);
        if (lemma) {
          best = { text, lemma, word: true };
          end = j;
        }
      }
    }
    result.push(best);
    i = end;
  }
  return result;
}

function joinNames(pieces: Piece[], text: string) {
  const names = new Map(Array.from(segmenter.segment(text))
    .filter(({ segment }) => segment.length > 1 && han.test(segment))
    .map(({ segment, index }) => [index, segment]));
  const result: Piece[] = [];
  let offset = 0;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (!piece) continue;
    const name = names.get(offset);
    const parts = name ? pieces.slice(i, i + name.length) : [];
    if (name && parts.map(part => part.text).join("") === name) {
      result.push({ text: name, lemma: name, word: true });
      i += parts.length - 1;
      offset += name.length;
    } else {
      result.push(piece);
      offset += piece.text.length;
    }
  }
  return result;
}

function restore(text: string, pieces: Piece[], origins: number[]) {
  const result: Token[] = [];
  let offset = 0;
  let start = 0;
  for (const piece of pieces) {
    offset += piece.text.length;
    const end = origins[offset] ?? text.length;
    if (end <= start) continue;
    const surface = text.slice(start, end);
    result.push({ text: surface, word: piece.word, ...(piece.word && piece.lemma !== surface && { lemma: piece.lemma }) });
    start = end;
  }
  return result;
}

async function read(text: string): Promise<Piece[]> {
  const { tokens } = await readText(text, options);
  const pieces = tokens.map(token => ({ text: token.text, lemma: token.form, word: token.kind !== "other" }));
  const words = Array.from(segmenter.segment(text));
  let offset = 0;
  for (const [i, piece] of pieces.entries()) {
    const start = offset + 1;
    offset += piece.text.length;
    if (!i || !/^[はがをにもとでのへ][ぁ-ゖ]{1,2}$/.test(piece.text)) continue;
    const crossing = words.find(word => word.index === start);
    if (crossing && start + crossing.segment.length > offset)
      return [...pieces.slice(0, i), { text: piece.text.slice(0, 1), lemma: piece.text.slice(0, 1), word: true }, ...await read(text.slice(start))];
  }
  return pieces;
}

async function splitLine(text: string, stems: Stems) {
  if (!text) return [];
  const { value, origins } = plain(text);
  const pieces = await read(value);
  if (pieces.map(piece => piece.text).join("") !== value) return [{ text, word: false }];
  return restore(text, joinNames(correct(joinStems(pieces, stems), stems), value), origins);
}

export function createSplitter(verbs: Stems) {
  const stems: Stems = Object.assign(Object.create(null), verbs);
  let queue: Promise<unknown> = Promise.resolve();
  async function split(texts: string[]) {
    const lines: Token[][] = [];
    for (const text of texts) lines.push(await splitLine(text, stems));
    return lines;
  }
  return (texts: string[]) => {
    if (texts.length < 2) return split(texts);
    const result = queue.then(() => split(texts));
    queue = result.catch(() => undefined);
    return result;
  };
}
