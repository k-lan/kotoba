export const pagePaths = ["/", "/review", "/mine", "/words"];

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
export type MarkWord = (mark: WordMark) => Promise<void>;

export type GeneratedAction =
  | { action: "state" | "make" | "celebrated" }
  | { action: "switch"; on: boolean }
  | { action: "known" | "reject"; id: string }
  | { action: "restore"; eventId: string };
export type GeneratedCard = { id: string; ja: string; target: string; definition: string; audio: string };
export type GeneratedState = { on: boolean; ready: GeneratedCard[] };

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
export const skillName = (skill: string) => (skill === "listening" ? "聞き取り" : "読解");
export const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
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
