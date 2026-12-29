import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { api, type SavedCard, type WordCard } from "../../contracts.ts";
import { Button, rowHighlight, smoothly } from "../../ui.tsx";
import { Japanese } from "../../words.tsx";
import { cardSearch, usesWord, type Spelled } from "./uses.ts";
import { post } from "./learning.ts";
import { readSentence } from "./queries.ts";

const shortList = 3;

export function useWordCards(word: Spelled | undefined, exclude: string | undefined, clean: (text: string) => string) {
  return useQuery({
    enabled: !!word,
    queryKey: ["learning", "cards", word, exclude],
    queryFn: async () => {
      if (!word) return [];
      const { forms, stems } = cardSearch(word);
      const found = await post<WordCard[]>(api.wordCards, { reading: word.reading, forms, stems, exclude });
      const checked = await Promise.all(found.map(async (card) => {
        const ja = clean(card.ja);
        const uses = card.fit !== "possible" || usesWord(await readSentence(ja), forms);
        return uses ? [{ ...card, ja, target: clean(card.target) }] : [];
      }));
      return checked.flat();
    },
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
                {card.fit === "target" && <span className="pointer-events-none relative shrink-0 text-xs text-leaf">覚える言葉</span>}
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
