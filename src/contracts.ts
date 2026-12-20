export const api = Object.freeze({
  home: "/api/home",
  today: "/api/today",
  stats: "/api/stats",
  rate: "/api/rate",
  undo: "/api/undo",
  edit: "/api/edit",
  words: "/api/words",
  word: "/api/word",
  dictionary: "/api/dictionary",
  profile: "/api/profile",
  progress: "/api/progress",
  events: "/api/events",
  create: "/api/create",
  undoCreation: "/api/create/undo",
  media: "/api/media",
  logout: "/logout",
});

export type StudyPath = (typeof api)[keyof typeof api];
export const maxCardBytes = 8 * 1024 ** 2;
export const maxClipMs = 60_000;
export const undoWindowMs = 5 * 60_000;

export type CardFields = { ja: string; target: string; definition: string };
export type CardOrigin = { source: string; startMs: number; endMs: number; frameMs: number };
export type CardMedia = { audio: File; image: File };
export type CardDraft = CardFields & Partial<CardMedia> & { origin?: CardOrigin };
export type Creation = { receipt: string; source?: string };
export type SaveResult = { added: false } | ({ added: true } & Creation);
