import type { WordPiece } from "../../contracts.ts";
import { normalize } from "./data.ts";

export type Spelled = { written: string; reading: string; others: readonly string[]; kana: boolean };

function stem(form: string) {
  const kanji = /^.*\p{Script=Han}/u.exec(form)?.[0];
  if (kanji) return kanji;
  return form.length > 2 && /[うくぐすつぬぶむるい]$/.test(form) ? form.slice(0, -1) : form;
}

export function cardSearch({ written, reading, others, kana }: Spelled) {
  const forms = [...new Set([written, ...others.filter((form) => form.length > 1), ...(kana ? [reading] : [])])].slice(0, 30);
  return { forms, stems: [...new Set(forms.map(stem))] };
}

export function usesWord(pieces: readonly WordPiece[], forms: readonly string[]) {
  const wanted = new Set(forms.map(normalize));
  return pieces.some(({ text, detail }) => wanted.has(normalize(text)) || !!detail?.[5] && wanted.has(normalize(detail[5])));
}
