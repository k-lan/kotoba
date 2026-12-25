export const pagePaths = ["/", "/review", "/mine", "/words", "/pitch"];

export const api = Object.freeze({
  today: "/api/today",
  stats: "/api/stats",
  rate: "/api/rate",
  undo: "/api/undo",
  edit: "/api/edit",
  words: "/api/words",
  wordChoice: "/api/words/choice",
  word: "/api/word",
  generated: "/api/generated",
  deleted: "/api/deleted",
  suggestions: "/api/suggestions",
  examples: "/api/examples",
  expressions: "/api/expressions",
  translate: "/api/translate",
  speech: "/api/speech",
  subtitleLines: "/api/subtitle-lines",
  wordSenses: "/api/word-senses",
  dictionary: "/api/dictionary",
  profile: "/api/profile",
  progress: "/api/progress",
  events: "/api/events",
  pitch: "/api/pitch",
  cards: "/api/cards",
  create: "/api/create",
  undoCreation: "/api/create/undo",
  media: "/api/media",
  logout: "/logout",
});

export const wordStates = Object.freeze(["UNKNOWN", "DECK", "KNOWN", "IGNORED"] satisfies ("UNKNOWN" | "DECK" | "KNOWN" | "IGNORED")[]);
export type WordMark = { word: string; reading: string; status: (typeof wordStates)[number] };
export type Token = { text: string; word: boolean; lemma?: string };
export type SplitLines = (texts: string[], names: readonly string[]) => Promise<Token[][]>;
export type WordQuestion = { kind: "word" | "cut"; before: string; target: string; after: string; options: string[] };
export type MarkWord = {
  preview: (mark: WordMark) => (() => void) | undefined;
  save: (mark: WordMark) => Promise<void>;
  refresh: () => void;
};

export type GeneratedAction =
  | { action: "state" | "make" | "celebrated" }
  | { action: "switch"; on: boolean }
  | { action: "known" | "reject"; id: string }
  | { action: "restore"; eventId: string };
export type GeneratedCard = { id: string; ja: string; target: string; definition: string; audio: string };
export type GeneratedState = { on: boolean; ready: GeneratedCard[] };

export const videoKinds = Object.freeze(["youtube", "anime", "drama", "film"] satisfies ("youtube" | "anime" | "drama" | "film")[]);
export type VideoKind = (typeof videoKinds)[number];
export type SuggestedVideo = {
  id: number;
  kind: VideoKind;
  title: string;
  channel?: string;
  video?: string;
  minutes: number;
  episodes: number;
  genres: number[];
  tags: string[];
  rating: number;
  speed: number;
  words: [count: number, words: string][];
  at: number;
};
export type SuggestionChoice = "like" | "hide";
export type SuggestionAction =
  | { action: "list" }
  | { action: "cover"; id: number }
  | { action: "choose"; id: number; choice: SuggestionChoice | null };
export type Suggestions = { videos: SuggestedVideo[]; choices: Record<string, SuggestionChoice> };

export type DeletedAction =
  | { action: "list" }
  | { action: "delete"; id: string }
  | { action: "restore"; eventId: string };
export type DeletedCard = CardFields & { eventId: string; at: number };

export type StudyPath = (typeof api)[keyof typeof api];
export const maxCardBytes = 8 * 1024 ** 2;
export const maxClipMs = 60_000;
export const undoWindowMs = 5 * 60_000;

export const japaneseText = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
export const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
export const kana = (text: string) => text.normalize("NFKC").replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
export const moraOf = (reading: string): string[] => reading.match(/[ぁ-ゖァ-ヺー][ゃゅょャュョァィゥェォ]?/gu) ?? [];

export function accentDrops(reading: string, accent: string) {
  const mora = moraOf(reading);
  if (mora.join("") !== reading) return [];
  const drops = accent.split(",").map((tag) =>
    tag === "h" ? 0 : tag === "a" ? 1 : tag === "o" ? mora.length : /^[kn]\d+$/.test(tag) ? Number(tag.slice(1)) : -1);
  return [...new Set(drops.filter((drop) => drop >= 0 && drop <= mora.length))];
}

export const pitchLevels = Object.freeze(["drop", "place"] satisfies ("drop" | "place")[]);
export type PitchLevel = (typeof pitchLevels)[number];
export type PitchShape = "flat" | "first" | "middle";
export const pitchShape = (drop: number): PitchShape => (drop === 0 ? "flat" : drop === 1 ? "first" : "middle");
export type PitchWord = { word: string; reading: string; meaning: string; clip: string; drop: number };
export type PitchScore = { shape: PitchShape; total: number; correct: number };
export type PitchRound = { words: PitchWord[]; today: number; scores: PitchScore[] };

export const skillName = (skill: string) => (skill === "listening" ? "聞き取り" : "読解");
export const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
export type WordDetail = readonly string[];
export type WordPiece = { text: string; detail?: WordDetail | undefined };
export type Furigana = { text: string; reading?: string | undefined };

export function overlay(pieces: readonly WordPiece[], known: readonly WordPiece[]) {
  const starts = new Map<number, WordPiece>();
  let at = 0;
  for (const piece of pieces) {
    starts.set(at, piece);
    at += piece.text.length;
  }
  const result: WordPiece[] = [];
  at = 0;
  for (const part of known) {
    const end = at + part.text.length;
    if (part.detail) result.push(part);
    else {
      let rest = "";
      for (let i = at; i < end;) {
        const piece = starts.get(i);
        if (piece && piece.text.length && i + piece.text.length <= end) {
          if (rest) result.push({ text: rest });
          rest = "";
          result.push(piece);
          i += piece.text.length;
        } else rest += part.text[i++ - at] ?? "";
      }
      if (rest) result.push({ text: rest });
    }
    at = end;
  }
  return result;
}

export function arrange(text: string, pieces: readonly WordPiece[] | undefined, furigana: readonly Furigana[]) {
  const spans: { start: number; end: number; reading: string }[] = [];
  let end = 0;
  for (const part of furigana) {
    const start = end;
    end += part.text.length;
    if (part.reading) spans.push({ start, end, reading: part.reading });
  }
  const words = pieces?.map((piece) => piece.text).join("") === text ? pieces : [{ text }];
  const result: { detail?: WordDetail | undefined; parts: Furigana[] }[] = [];
  let start = 0;
  end = 0;
  let detail: WordDetail | undefined;
  for (const word of words) {
    detail = start === end ? word.detail : [text.slice(start, end + word.text.length), ""];
    end += word.text.length;
    if (spans.some((span) => span.start < end && span.end > end)) continue;
    const parts: Furigana[] = [];
    let at = start;
    for (const span of spans) {
      if (span.start < start || span.end > end) continue;
      if (span.start > at) parts.push({ text: text.slice(at, span.start) });
      parts.push({ text: text.slice(span.start, span.end), reading: span.reading });
      at = span.end;
      if (detail && !detail[5] && span.start === start && span.end === end) detail = [text.slice(start, end), span.reading];
    }
    if (at < end) parts.push({ text: text.slice(at, end) });
    result.push({ detail, parts });
    start = end;
  }
  return result;
}

export type ReadWord = { text: string; unknown: boolean; lemma?: string; rare?: true; plain?: true };
export type Level = "easy" | "flow" | "stretch" | "hard";
export type Understanding = { share: number; level: Level; fresh: { word: string; count: number }[] };
export const levelNames = Object.freeze({ easy: "やさしい", flow: "ちょうどいい", stretch: "少し難しい", hard: "難しい" } satisfies Record<Level, string>);

export function understand(words: Iterable<readonly [word: ReadWord, count: number]>): Understanding | undefined {
  let total = 0;
  let missed = 0;
  const fresh = new Map<string, number>();
  for (const [{ text, lemma, unknown, plain }, count] of words) {
    if (!japaneseText.test(text)) continue;
    total += count;
    if (!unknown || plain) continue;
    missed += count;
    const word = lemma ?? text;
    fresh.set(word, (fresh.get(word) ?? 0) + count);
  }
  if (total < 50) return;
  const share = 1 - missed / total;
  return {
    share, level: share >= 0.975 ? "easy" : share >= 0.935 ? "flow" : share >= 0.88 ? "stretch" : "hard",
    fresh: Array.from(fresh, ([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count),
  };
}
export const percent = (share: number) => Math.floor(share * 100) + "%";

export type Insight = {
  examples: { sentence: string }[];
  history: { skill: string; total: number; passed: number }[];
};

export async function loadAsset<T>(name: string, failure = "辞書を読み込めませんでした"): Promise<T> {
  const response = await fetch("/assets/" + name + ".json");
  if (!response.ok) throw new Error(failure);
  return response.json();
}

export function inOrder() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>) => {
    const result = last.then(run);
    last = result.catch(() => undefined);
    return result;
  };
}

export type CardFields = { ja: string; target: string; definition: string };
export type CardOrigin = { source: string; startMs: number; endMs: number; frameMs: number };
export type CardMedia = { audio: File; image: File };
export type CardDraft = CardFields & Partial<CardMedia> & { origin?: CardOrigin; checkTarget?: boolean };
export type Creation = { receipt: string; source?: string };
export type SaveResult = { added: false; existingTarget?: string } | ({ added: true } & Creation);

export type SavedCard = CardFields & {
  id: string;
  audio: string | null;
  image: string | null;
  source: string;
  startMs: number | null;
  created: number;
};

export type CardPage = { items: SavedCard[]; next: number | null };
