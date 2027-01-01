import type { CardFields, KanjiMeaning } from "../../contracts.ts";
import { cleanText, definitionParts } from "./definition.ts";
import { kanjiMeanings } from "./kanji.ts";
import { annotated, around, type Analysis } from "./language.ts";

export { cleanText, definitionParts, editableDefinition } from "./definition.ts";
export { reviewTimer } from "./timer.ts";

export type Prompt = "audio" | "written" | "text";
export type Attempt = ReturnType<typeof newAttempt>;

const meanings = new Map(kanjiMeanings.split("\n").map(line => [line.slice(0, 1), line.slice(1)]));

export function kanjiOf(target: string): KanjiMeaning[] {
  const kanji = [...new Set(cleanText(target).match(/[一-龯]/g))];
  if (kanji.length < 2 || kanji.length > 4) return [];
  return kanji.flatMap(character => {
    const meaning = meanings.get(character);
    return meaning ? [{ kanji: character, meaning }] : [];
  });
}

export function cardText(note: (CardFields & { detail?: string | null; analysis?: string | null }) | undefined) {
  const details: (string | string[])[][] = note?.detail ? JSON.parse(note.detail) : [];
  const analysis: Analysis | undefined = note?.analysis ? JSON.parse(note.analysis) : undefined;
  const target = analysis?.target?.[0] ?? note?.target ?? "";
  const definition = analysis?.definition ?? note?.definition ?? "";
  const sentence = annotated(cleanText(note?.ja ?? ""), details[0], analysis);
  return { details, analysis, target, definition, sentence, parts: definitionParts(definition), kanji: kanjiOf(target) };
}

export function promptFor(written: boolean, audio: boolean, wordFirst: boolean): Prompt {
  if (written) return "written";
  return audio && !wordFirst ? "audio" : "text";
}

export function frontText(ja: string, target: string, written: boolean, wordFirst: boolean) {
  const [sentence, word] = [cleanText(ja), cleanText(target)];
  if (written ? wordFirst && word : true) return { before: word || sentence, word: "", after: "" };
  const [before, marked, after] = around(sentence, word);
  return { before, word: marked, after };
}

export function newAttempt(attempt: string, prompt: Prompt, started: number) {
  return {
    attempt, started, prompt: prompt === "audio" ? "audio" : "text",
    heard: false, flipMs: -1, hintMs: -1, promptReplays: 0, answerReplays: 0,
  };
}

export function countReplay(attempt: Attempt, shown: boolean, seeking = false) {
  if (shown) attempt.answerReplays++;
  else if (seeking || attempt.heard || attempt.prompt !== "audio") attempt.promptReplays++;
}
