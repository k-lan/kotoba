import type { Word } from "./lexicon.ts";

export type Spelled = { forms: string[]; reading: string };

export function spelled({ written, reading, forms, senses }: Pick<Word, "written" | "reading" | "forms" | "senses">, kana = false): Spelled {
  const usual = kana || senses?.some((sense) => sense.marks.includes("uk"));
  return {
    forms: [...new Set([written, ...forms.filter((form) => form.length > 1), ...(usual ? [reading] : [])])].slice(0, 30),
    reading,
  };
}
