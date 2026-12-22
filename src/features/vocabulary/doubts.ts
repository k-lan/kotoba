import { readText } from "@johnmorrisdotca/jisho/words";
import type { SplitLines, Token, WordQuestion } from "../../contracts.ts";

type Doubt = { line: number; from: number; to: number; kind: WordQuestion["kind"]; options: { label: string; tokens: Token[] }[] };

const options = { mode: "unfiltered" } satisfies Parameters<typeof readText>[1];
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const kana = /^[ぁ-ゖー]+$/;
const settled = new Set(("この その あの どの して した する しない いる いた いて いない なる なった なって ない から まで だけ です ます でも とか けど ので のに よう そう こう " +
  "どう ここ そこ あそこ どこ これ それ あれ どれ もう まだ また という って いう こと もの とき ところ ため はい ええ うん いや さん くん ちゃん たち なに なん だれ いい みたい など なんか なんで").split(" "));
const particles = new Set("は が を に で と も の へ や か ね よ な さ わ ぞ ぜ だ て た から まで より など って とか だけ しか けど のに ので です でも には では とは にも".split(" "));
const limit = 5;

async function meanings(token: Token) {
  const { tokens } = await readText(token.text, options);
  const first = tokens[0];
  if (tokens.length !== 1 || !first?.word) return [];
  const found = new Map<string, { label: string; tokens: Token[] }>();
  const spelled = kana.test(token.text);
  for (const { word, form } of [{ word: first.word, form: first.form }, ...first.alternatives]) {
    if (!word.common) continue;
    const plain = word.senses[0]?.marks.includes("uk") || !spelled;
    const lemma = plain ? form : word.written;
    const old = found.get(lemma);
    if (old) {
      if (old.label.length < 120) old.label += "; " + word.meaning.split(/[;,]/)[0];
      continue;
    }
    found.set(lemma, {
      label: lemma + "（" + word.reading + "）" + word.meaning.slice(0, 60),
      tokens: [{ text: token.text, word: true, ...(lemma !== token.text && { lemma }) }],
    });
  }
  return [...found.values()].slice(0, limit);
}

async function piece(text: string): Promise<Token | undefined> {
  if (particles.has(text)) return { text, word: true };
  if (text.length < 2) return undefined;
  const { tokens } = await readText(text, options);
  const first = tokens[0];
  return tokens.length === 1 && first?.word?.common
    ? { text, word: true, ...(first.form !== text && { lemma: first.form }) } : undefined;
}

async function divisions(text: string, pieces: number): Promise<Token[][]> {
  const whole = await piece(text);
  const result = whole ? [[whole]] : [];
  if (pieces < 2) return result;
  for (let i = 1; i < text.length; i++) {
    const first = await piece(text.slice(0, i));
    if (!first) continue;
    for (const rest of await divisions(text.slice(i), pieces - 1)) result.push([first, ...rest]);
  }
  return result;
}

const show = (tokens: readonly Token[]) => tokens.map(token => token.text).join(" | ");

async function cuts(tokens: Token[]) {
  const text = tokens.map(token => token.text).join("");
  const words = Array.from(segmenter.segment(text), ({ index, segment }) => ({ from: index, to: index + segment.length }));
  const result: Omit<Doubt, "line">[] = [];
  let end = 0;
  let last = 0;
  for (let i = 0; i < tokens.length - 1; i++) {
    end += tokens[i]?.text.length ?? 0;
    if (i < last || !words.some(({ from, to }) => from < end && end < to)) continue;
    let from = i;
    let to = i + 2;
    const near = tokens[i + 2];
    if (near && kana.test(near.text) && near.text.length < 3) to++;
    const before = tokens[i - 1];
    if (i > last && before && kana.test(before.text) && before.text.length < 2) from--;
    const span = tokens.slice(from, to);
    const joined = span.map(token => token.text).join("");
    if (joined.length > 8 || !span.every(token => token.word && /^[ぁ-ゖー\p{Script=Han}]+$/u.test(token.text))) continue;
    const ours = show(span);
    const others = (await divisions(joined, 3)).filter(option => show(option) !== ours)
      .sort((a, b) => a.length - b.length).slice(0, limit - 1);
    if (!others.length) continue;
    result.push({ from, to, kind: "cut", options: [span, ...others].map(option => ({ label: show(option), tokens: option })) });
    last = to;
  }
  return result;
}

async function doubts(tokens: Token[], line: number): Promise<Doubt[]> {
  const found = await cuts(tokens);
  for (const [i, token] of tokens.entries()) {
    if (!token.word || token.text.length < 2 || settled.has(token.text) || !/[ぁ-ゖ]/.test(token.text) ||
      /[^ぁ-ゖー\p{Script=Han}々]/u.test(token.text) || found.some(({ from, to }) => i >= from && i < to)) continue;
    const choices = await meanings(token);
    if (choices.length > 1) found.push({ from: i, to: i + 1, kind: "word", options: choices });
  }
  return found.map(doubt => ({ ...doubt, line }));
}

function apply(tokens: Token[], found: { doubt: Doubt; choice: number }[]) {
  const result = tokens.slice();
  for (const { doubt, choice } of found.sort((a, b) => b.doubt.from - a.doubt.from)) {
    const chosen = doubt.options[choice];
    if (chosen) result.splice(doubt.from, doubt.to - doubt.from, ...chosen.tokens);
  }
  return result;
}

const rest = () => new Promise(resolve => setTimeout(resolve));

export function createRefiner(split: SplitLines, ask: (questions: WordQuestion[]) => Promise<(number | null)[]>): SplitLines {
  let queue: Promise<unknown> = Promise.resolve();
  async function refine(texts: string[], names: readonly string[]) {
    const lines = await split(texts, names);
    const found: Doubt[] = [];
    for (const [i, tokens] of lines.entries()) {
      if (!/[ぁ-ゖ]/.test(texts[i] ?? "")) continue;
      found.push(...await doubts(tokens, i));
      await rest();
    }
    if (!found.length) return lines;
    const questions = found.map(({ line, from, to, kind, options: choices }): WordQuestion => {
      const part = (a: number, b?: number) => (lines[line] ?? []).slice(a, b).map(token => token.text).join("");
      return {
        kind, before: ((texts[line - 1] ?? "").slice(-60) + "\n" + part(0, from)).slice(-160), target: part(from, to),
        after: (part(to) + "\n" + (texts[line + 1] ?? "").slice(0, 60)).slice(0, 160), options: choices.map(choice => choice.label),
      };
    });
    const answers = await ask(questions);
    return lines.map((tokens, line) => apply(tokens, found.flatMap((doubt, i) => {
      const choice = answers[i];
      return doubt.line === line && typeof choice === "number" ? [{ doubt, choice }] : [];
    })));
  }
  return (texts, names) => {
    const result = queue.then(() => refine(texts, names));
    queue = result.catch(() => undefined);
    return result;
  };
}
