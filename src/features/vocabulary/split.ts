import { readText } from "@johnmorrisdotca/jisho/words";
import type { Token } from "../../contracts.ts";

type Piece = { text: string; lemma: string; word: boolean; missing?: boolean; name?: boolean };
type Stems = Record<string, string>;
const options = { mode: "unfiltered" } satisfies Parameters<typeof readText>[1];
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const spoken: [string, string][] = [
  ["(?<=[\\p{Script=Han}々][\\p{M}\\p{Cf}]*)[(（]\\p{Cf}*[ぁ-ゖァ-ヺー]+\\p{Cf}*[)）]", ""],
  ["(?<=わか)んな(?=い|く|か)", "らな"],
  ["な(?:きゃ|くちゃ)", "ない"],
  ["(?<=[\\p{Script=Han}][か]?)んない", "らない"],
  ["(?<=て|んで)ん(?=の|だ|じゃ|で)", "いる"],
  ["(?<=\\p{Script=Han}[ぁ-ゖ]?[らわかさたなばまきけせべめれえ]|(?<!そし)て|んで|[もはを]し)ね[えぇ]", "ない"],
  ["すげ[えぇー]", "すごい"],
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
    if (lemma === "分かつ" && /^分か/.test(text)) return [{ text, lemma: "分かる", word }];
    const past = lemma === text && /^\p{Script=Han}.*って$/u.test(text) && stems[text.slice(0, -2) + "り"];
    if (past) return [{ text, lemma: past, word }];
    if (text === "しろ" && before !== "お") return [{ text, lemma: "する", word }];
    if (word && lemma === text && /^\p{Script=Han}.*[ぁ-ゖ]$/u.test(text)) {
      const verb = stems[text];
      if (verb && after === "に" && /^[行来い]/.test(pieces[i + 2]?.text ?? "")) return [{ text, lemma: verb, word }];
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
        const lemma = kanji && /[ぁ-ゖ]$/.test(text) && stems[text] ||
          (text.length > 2 && text.endsWith("ろ") || !/^[ぁ-ゖ\p{Script=Han}]/u.test(pieces[j + 1]?.text ?? "")) && command(text, stems);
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

function joinKatakana(pieces: Piece[], text: string) {
  const starts = new Set(Array.from(segmenter.segment(text), ({ index }) => index));
  const result: Piece[] = [];
  let offset = 0;
  for (let i = 0; i < pieces.length;) {
    let end = i;
    while (/^[ァ-ヺー]+$/.test(pieces[end]?.text ?? "")) end++;
    const run = pieces.slice(i, Math.max(end, i + 1));
    const name = run.map(piece => piece.text).join("");
    let inside = offset;
    const whole = run.length > 1 && run.some((piece, j) => {
      const split = j > 0 && !starts.has(inside);
      inside += piece.text.length;
      return split || piece.missing || piece.text.length < 2;
    });
    result.push(...whole ? [{ text: name, lemma: name, word: true }] : run);
    offset += name.length;
    i += run.length;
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
    result.push({ text: surface, word: piece.word && !piece.name, ...(piece.word && piece.lemma !== surface && { lemma: piece.lemma }) });
    start = end;
  }
  return result;
}

const particle = "(?=$|[^ぁ-ゖ]|[なだでにはがをもへのとか]|って|から|まで|より)";
const fixed: [string, string?][] = [
  ["(?<=[（(])[ぁ-ゖァ-ヺー]{2,8}(?=[）)])"],
  ["(?<=[（(][\\p{Script=Han}々]{2,6})[ぁ-ゖ]{2,6}(?=[）)])"],
  ["(?<![ぁ-ゖァ-ヺー\\p{Script=Han}])(?:[えはまおわ]っ|へえ+|へー+|はあ+|おお+|うわあ+|いやあ+|やあ|ああっ|おおっ|うわっ|わあっ?|ええっ)(?![ぁ-ゖー])"],
  ["(?<=[ただいのなじうくぐすつぬぶむる])と(?:き|ころ)" + particle],
  ["(?<=[たの]|(?<![ぁ-ゖ\\p{Script=Han}]))あと(?=$|[^ぁ-ゖ]|[でにはのも]|やっぱ)"],
  ["(?<=[いなるただう])こと(?=って|もな)"],
  ["(?<=ん)でしょう?(?!っ)", "です"],
  ["(?<=[ァ-ヺー]|\\p{Script=Han}[いりえけ]?|(?<!ませ)ん)でし(?=た)", "です"],
  ["(?<=[んの])だ(?:ろう?|ったら)", "だ"],
  ["(?<![ぁ-ゖ])なん(?=だろう)", "なに"],
  ["もの(?:すごく|すごい)", "ものすごい"],
  ["すご[くい]", "すごい"],
  ["たぶん"],
  ["(?<=ー|(?![姉兄父母婆爺赤])\\p{Script=Han})ちゃん"],
  ["やっぱり?"],
  ["(?<=[いただるなようく])じゃん(?!け)"],
  ["すまん(?!じゅ)", "すまない"],
];
const anchors = new RegExp(fixed.map(([pattern], i) => "(?<a" + i + ">" + pattern + ")").join("|") +
  "|(?<cut>(?<=[てで])(?=いただ[いきけくこ])|(?<=[ぁ-ゖ])(?=[ァ-ヺ][ァ-ヺー]))", "gu");
async function read(text: string, names: RegExp | undefined, stems: Stems): Promise<Piece[]> {
  const spans: { start: number; end: number; lemma: string; name: boolean }[] = [];
  for (const { 0: name, index } of names ? text.matchAll(names) : [])
    spans.push({ start: index, end: index + name.length, lemma: name, name: true });
  for (const { 0: found, index, groups } of text.matchAll(anchors)) {
    const end = index + found.length;
    if (spans.some(span => index < span.end && end > span.start)) continue;
    const rule = fixed.findIndex((_, i) => groups?.["a" + i] !== undefined);
    spans.push({ start: index, end, lemma: fixed[rule]?.[1] ?? found, name: rule === 0 || rule === 1 });
  }
  spans.sort((a, b) => a.start - b.start);
  const pieces: Piece[] = [];
  let offset = 0;
  for (const { start, end, lemma, name } of spans) {
    pieces.push(...await readPart(text.slice(offset, start), stems));
    if (end > start) pieces.push({ text: text.slice(start, end), lemma, word: true, name });
    offset = end;
  }
  return [...pieces, ...await readPart(text.slice(offset), stems)];
}

async function readPart(text: string, stems: Stems): Promise<Piece[]> {
  const { tokens } = await readText(text, options);
  const pieces = tokens.map(token => ({ text: token.text, lemma: token.form, word: token.kind !== "other", missing: token.kind === "unknown" }));
  const words = Array.from(segmenter.segment(text));
  let offset = 0;
  for (const [i, piece] of pieces.entries()) {
    const start = offset + 1;
    offset += piece.text.length;
    if (!i || !/^[はがをにもとでのへ][ぁ-ゖ]{1,2}$/.test(piece.text)) continue;
    const crossing = words.find(word => word.index === start);
    if (crossing && start + crossing.segment.length > offset)
      return [...pieces.slice(0, i), { text: piece.text.slice(0, 1), lemma: piece.text.slice(0, 1), word: true }, ...await readPart(text.slice(start), stems)];
  }
  offset = 0;
  for (const [i, piece] of pieces.entries()) {
    const next = pieces[i + 1]?.text ?? "";
    const start = offset;
    offset += piece.text.length;
    if (!/^[\p{Script=Han}々]$/u.test(piece.text) || next.length < 2 || /^[ぁ-ゖ]ろ$/.test(next)) continue;
    const compound = words.find(word => word.index === start)?.segment ?? "";
    const size = /^[ぁ-ゖ]/.test(next) ? [2, 1].find(n => next.length > n && stems[piece.text + next.slice(0, n)])
      : han.test(compound) && compound.length > 1 && compound.length - 1 < next.length ? compound.length - 1 : undefined;
    if (!size) continue;
    const joined = piece.text + next.slice(0, size);
    return [...pieces.slice(0, i), { text: joined, lemma: stems[joined] ?? joined, word: true }, ...await readPart(text.slice(start + joined.length), stems)];
  }
  return pieces;
}

async function splitLine(text: string, stems: Stems, names: RegExp | undefined) {
  if (!text) return [];
  const { value, origins } = plain(text);
  const pieces = await read(value, names, stems);
  if (pieces.map(piece => piece.text).join("") !== value) return [{ text, word: false }];
  return restore(text, joinNames(correct(joinStems(joinKatakana(pieces, value), stems), stems), value), origins);
}

async function nameMatcher(names: readonly string[], stems: Stems) {
  const kept: string[] = [];
  for (const name of names) {
    if (!/^[\p{Script=Han}々]{2,6}$/u.test(name)) continue;
    const pieces = await readPart(name, stems);
    const ordinary = pieces.every(({ text, missing }, i) => !missing && (text.length > 1 || i > 0 && i === pieces.length - 1 && /[班部員長者人達生役家]/.test(text)));
    if (!ordinary) kept.push(name);
  }
  kept.sort((a, b) => b.length - a.length);
  return kept.length ? new RegExp(kept.join("|"), "gu") : undefined;
}

export function createSplitter(verbs: Stems) {
  const stems: Stems = Object.assign(Object.create(null), verbs);
  const matchers = new Map<string, Promise<RegExp | undefined>>();
  let queue: Promise<unknown> = Promise.resolve();
  async function split(texts: string[], names: readonly string[]) {
    const key = names.join("\n");
    let matcher = matchers.get(key);
    if (!matcher) {
      matchers.clear();
      matchers.set(key, matcher = nameMatcher(names, stems));
    }
    const known = await matcher;
    const lines: Token[][] = [];
    for (const text of texts) lines.push(await splitLine(text, stems, known));
    return lines;
  }
  return (texts: string[], names: readonly string[] = []) => {
    if (texts.length < 2) return split(texts, names);
    const result = queue.then(() => split(texts, names));
    queue = result.catch(() => undefined);
    return result;
  };
}
