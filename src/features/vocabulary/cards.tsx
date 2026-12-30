import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { api, type SavedCard, type WordCard } from "../../contracts.ts";
import { Button, rowHighlight, smoothly } from "../../ui.tsx";
import { Japanese } from "../../words.tsx";
import { wordStates } from "./coverage.ts";
import { post } from "./learning.ts";
import { connected, watchConnection } from "./offline.ts";
import { useVocabulary } from "./queries.ts";
import type { Spelled } from "./spelling.ts";

const shortList = 3;
const batch = 40;

export function useWordStates() {
  const online = useSyncExternalStore(watchConnection, connected);
  const { data, stats: { data: progress }, keys } = useVocabulary(online);
  return useMemo(() => data && progress && keys && wordStates(data.words, progress, keys), [data, progress, keys]);
}

export function useWordCards(words: readonly Spelled[], exclude: string | undefined) {
  const online = useSyncExternalStore(watchConnection, connected);
  const groups = Array.from({ length: Math.ceil(words.length / batch) }, (_, i) => words.slice(i * batch, (i + 1) * batch));
  return useQueries({
    queries: groups.map((group) => ({
      enabled: online,
      queryKey: ["learning", "cards", group, exclude],
      queryFn: () => post<WordCard[]>(api.wordCards, { words: group, exclude }),
    })),
    combine: (results) => ({
      cards: results.flatMap(({ data = [] }, i) => data.map((card) => ({ ...card, word: card.word + i * batch }))),
      isPending: results.some((result) => result.isPending),
      error: results.find((result) => result.error)?.error ?? null,
      refetch: () => Promise.all(results.filter((result) => result.error).map((result) => result.refetch())),
    }),
  });
}

export function WordCards({ cards, show }: { cards: WordCard[]; show: (card: SavedCard) => ReactNode }) {
  const [expanded, expand] = useState(false);
  const [selected, select] = useState<string>();
  return (
    <>
      <ul aria-label="この言葉のカード">
        {(expanded ? cards : cards.slice(0, shortList)).map((card) => {
          const open = selected === card.id;
          return (
            <li key={card.id}>
              <div className={"flex min-h-12 items-center gap-3 " + rowHighlight}>
                <Button
                  variant="ghost"
                  size="none"
                  aria-label={card.ja}
                  aria-expanded={open}
                  onClick={() => smoothly(() => select(open ? undefined : card.id))}
                  className="absolute inset-0 rounded-panel motion-safe:enabled:active:scale-100"
                />
                <span className={"pointer-events-none relative min-w-0 flex-1 font-card text-lg " + (open ? "py-2 wrap-anywhere [&>span]:pointer-events-auto" : "truncate")}>
                  {open ? <Japanese text={card.ja} /> : card.ja}
                </span>
                <span className="pointer-events-none relative text-subtle">{open ? <CaretDownIcon /> : <CaretRightIcon />}</span>
              </div>
              {open && show(card)}
            </li>
          );
        })}
      </ul>
      {cards.length > shortList && (
        <Button size="sm" className="mt-1" aria-expanded={expanded} onClick={() => smoothly(() => expand(!expanded))}>
          {expanded ? "閉じる" : "すべて見る"}
        </Button>
      )}
    </>
  );
}
