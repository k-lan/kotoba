import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SavedCard } from "../../contracts.ts";
import { fileSource } from "../../ui.tsx";
import { Japanese } from "../../words.tsx";
import { mediaQuery } from "./queries.ts";

export default function CardDetail({ card }: { card: SavedCard }) {
  const image = useQuery(mediaQuery(card.image ?? ""));
  const audio = useQuery(mediaQuery(card.audio ?? ""));
  const frame = useMemo(() => image.data ? fileSource(image.data) : undefined, [image.data]);
  const clip = useMemo(() => audio.data ? fileSource(audio.data) : undefined, [audio.data]);
  return (
    <div className="flex flex-col gap-3 px-2 pt-1 pb-5 text-sm sm:pl-10">
      {card.target && <strong className="font-card text-xl font-medium text-oak"><Japanese text={card.target} /></strong>}
      {card.definition && <p className="whitespace-pre-line wrap-anywhere"><Japanese text={card.definition} /></p>}
      {image.isLoading && <span className="skeleton aspect-video h-48 max-w-full rounded-panel" />}
      {frame && <img className="ui-enter max-h-48 max-w-full self-start rounded-panel" ref={frame} alt="カードの画像" />}
      {(clip || audio.isLoading) && <audio controls className="max-w-full" ref={clip} />}
      {(image.error || audio.error) && <p role="alert">メディアを読み込めませんでした。</p>}
      <time className="text-subtle">{new Date(card.created).toLocaleString("ja-JP")}</time>
    </div>
  );
}
