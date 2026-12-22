import { useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { YoutubeLogoIcon } from "@phosphor-icons/react/YoutubeLogo";
import { api, clock, type CardPage, type SavedCard } from "../../contracts.ts";
import { Button, Crossfade, fileSource, smoothly } from "../../ui.tsx";
import { Japanese } from "../../words.tsx";
import { mediaQuery, post } from "./queries.ts";

function stamp(card: SavedCard) {
  if (card.startMs === null)
    return new Date(card.created).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });
  return clock(card.startMs / 1000);
}

function Detail({ card }: { card: SavedCard }) {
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

export default function RecentCards({ loading }: { loading: ReactNode }) {
  const [expanded, expand] = useState(false);
  const [selected, select] = useState<string>();
  const cards = useInfiniteQuery({
    queryKey: ["cards"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<CardPage> =>
      (await post(api.cards, undefined, "auto", pageParam ? "?before=" + pageParam : "")).json(),
    getNextPageParam: (page) => page.next,
  });
  const items = cards.data?.pages.flatMap((page) => page.items) ?? [];
  const list = (items.length > 0 || cards.isError) && (
    <section aria-labelledby="recentHeading" className="mt-12 pb-6 sm:mt-16">
      <div className="mb-2 flex min-h-11 items-center justify-between">
        <h2 id="recentHeading" className="text-sm text-subtle">
          最近追加したカード
        </h2>
        {items.length > 3 && (
          <Button
            variant="ghost"
            className="-mr-2 px-2 text-sm text-subtle"
            aria-expanded={expanded}
            onClick={() => smoothly(() => expand(!expanded))}
          >
            {expanded ? "閉じる" : "すべて見る"}
            <CaretRightIcon className={"transition-transform " + (expanded ? "rotate-90" : "")} />
          </Button>
        )}
      </div>
      <ul className="divide-y divide-ink/10">
        {(expanded ? items : items.slice(0, 3)).map((card, i) => {
          const youtube = card.source.startsWith("youtube:");
          const Icon = youtube ? YoutubeLogoIcon : card.source === "mkv" ? FilmStripIcon : PencilSimpleIcon;
          const open = selected === card.id;
          return (
            <li key={card.id} style={{ viewTransitionName: "recent-" + i }}>
              <div className="relative flex min-h-14 items-center gap-3 px-1 font-medium text-subtle sm:gap-4">
                <Button
                  variant="ghost"
                  size="none"
                  aria-label={card.ja}
                  aria-expanded={open}
                  onClick={() => smoothly(() => select(open ? undefined : card.id))}
                  className="absolute inset-0 rounded-panel motion-safe:enabled:active:scale-100"
                />
                <Icon size={20} className="pointer-events-none relative shrink-0" />
                <span className={"pointer-events-none relative min-w-0 flex-1 text-left font-card text-lg text-ink " + (open ? "py-2 wrap-anywhere [&>span]:pointer-events-auto" : "truncate")}>
                  {open ? <Japanese text={card.ja} /> : card.ja}
                </span>
                <span className="pointer-events-none relative hidden w-28 text-left text-sm sm:block">
                  {youtube ? "YouTube" : card.source === "mkv" ? "動画ファイル" : "手入力"}
                </span>
                <span className="pointer-events-none relative w-11 text-right text-sm tabular-nums">{stamp(card)}</span>
                <span className="pointer-events-none relative">{open ? <CaretDownIcon /> : <CaretRightIcon />}</span>
              </div>
              {open && <Detail card={card} />}
            </li>
          );
        })}
      </ul>
      {cards.isError ? (
        <Button variant="ghost" onClick={() => void cards.refetch()}>
          カードを再読み込み
        </Button>
      ) : (
        expanded &&
        cards.hasNextPage && (
          <Button variant="ghost" disabled={cards.isFetching} onClick={() => void cards.fetchNextPage()}>
            もっと見る
          </Button>
        )
      )}
    </section>
  );
  return <Crossfade pending={cards.isPending} loading={loading}>{list}</Crossfade>;
}
