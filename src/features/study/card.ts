type Draft = {
  ja: string;
  target: string;
  definition: string;
  audio?: File;
  image?: File;
  origin?: { source: string; startMs: number; endMs: number; frameMs: number };
};

export function cardForm(draft: Draft) {
  const body = new FormData();
  body.set("ja", draft.ja);
  body.set("target", draft.target);
  body.set("definition", draft.definition);
  if (draft.origin) {
    for (const [key, value] of Object.entries(draft.origin)) body.set(key, String(value));
  }
  if (draft.audio) body.set("audio", draft.audio, "audio");
  if (draft.image) body.set("image", draft.image, "image");
  return body;
}
