import type { CardDraft } from "../../contracts.ts";

export function madeMessage({ made, failed }: { made: number; failed: number }) {
  if (made) return made + "枚作成しました。" + (failed ? failed + "枚は作成できませんでした。" : "");
  return failed ? "カードを作成できませんでした。もう一度お試しください。" : "新しいカードはありません。";
}

export function cardForm(draft: CardDraft) {
  const body = new FormData();
  body.set("ja", draft.ja);
  body.set("target", draft.target);
  body.set("definition", draft.definition);
  if (draft.checkTarget) body.set("checkTarget", "1");
  if (draft.origin) {
    for (const [key, value] of Object.entries(draft.origin)) body.set(key, String(value));
  }
  if (draft.audio) body.set("audio", draft.audio, "audio");
  if (draft.image) body.set("image", draft.image, "image");
  return body;
}
