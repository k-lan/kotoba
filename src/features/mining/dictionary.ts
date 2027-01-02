import { loadAsset } from "../../contracts.ts";
import { queueLookups } from "../../lookup-queue.ts";
export type Entry = { spelling: string; reading: string; meaning: string };
export type Lookup = (text: string) => Promise<Entry | null>;
export type Find = (text: string) => Promise<{ written: string; reading: string; meaning: string } | null>;
type Page = { words: Record<string, [string, string]> };

export function candidates(text: string) {
  const forms = new Set([text]);
  if (text.length > 1) {
    const stem = text.replace(/(ませんでした|ました|ます|ません|たい|たくない|なかった|ない|た|て|れば|よう)$/, "");
    if (stem) forms.add(stem + "る");
    for (const [ending, replacements] of [
      ["っ", "うつる"], ["ん", "むぶぬ"], ["い", "くぐ"], ["し", "す"], ["き", "く"], ["み", "む"],
      ["り", "る"], ["ち", "つ"], ["か", "く"], ["ま", "む"], ["ら", "る"], ["わ", "う"],
    ] satisfies [string, string][]) {
      const base = text.replace(/[だで]$/, "") || stem;
      for (const word of [stem, base]) {
        if (word.endsWith(ending)) for (const tail of replacements) forms.add(word.slice(0,-1) + tail);
      }
    }
    if (text.endsWith("かった") || text.endsWith("く")) forms.add(text.replace(/かった$|く$/, "い"));
  }
  return [...forms].filter(word => word[0] === text[0]);
}

export async function findEntry(text: string, load: (n: number) => Promise<Page>, find?: Find): Promise<Entry | null> {
  if (!text || text.length > 100) return null;
  const { words } = await load(text.charCodeAt(0) % 128);
  for (const spelling of candidates(text)) {
    if (!Object.hasOwn(words, spelling)) continue;
    const pair = words[spelling];
    if (pair) return { spelling, reading: pair[0], meaning: pair[1] };
  }
  const found = await find?.(text);
  return found ? { spelling: found.written, reading: found.reading, meaning: found.meaning } : null;
}

const pages = new Map<number, Promise<Page>>();
function load(n: number) {
  const cached = pages.get(n);
  if (cached) return cached;
  const page = loadAsset<Page>("dict/" + n).catch(error => {
    pages.delete(n);
    throw error;
  });
  pages.set(n, page);
  return page;
}

const session = crypto.randomUUID();
export function miningLookup(text: string, entry: Entry | null, source: string) {
  return {
    id: crypto.randomUUID(), session, kind: "lookup", at: Date.now(), source, surface: text,
    lemma: entry?.spelling ?? text, reading: entry?.reading ?? "", matched: !!entry,
  };
}

export async function lookupWord(text: string, find: Find) {
  const entry = await findEntry(text, load, find);
  if (text.length <= 100) {
    void queueLookups([miningLookup(text, entry, "mine")]).catch(() => undefined);
  }
  return entry;
}
