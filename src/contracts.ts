export const pagePaths = ["/", "/review", "/mine", "/words"];

export const api = Object.freeze({
  home: "/api/home",
  today: "/api/today",
  stats: "/api/stats",
  rate: "/api/rate",
  undo: "/api/undo",
  edit: "/api/edit",
  words: "/api/words",
  wordChoice: "/api/words/choice",
  word: "/api/word",
  generated: "/api/generated",
  examples: "/api/examples",
  expressions: "/api/expressions",
  translate: "/api/translate",
  speech: "/api/speech",
  subtitleBreaks: "/api/subtitle-breaks",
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

export type StudyPath = (typeof api)[keyof typeof api];
export const maxCardBytes = 8 * 1024 ** 2;
export const maxClipMs = 60_000;
export const undoWindowMs = 5 * 60_000;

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
