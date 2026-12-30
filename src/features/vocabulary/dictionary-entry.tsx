import { BackButton, Button, LoadingRows, Retry, rowHighlight } from "../../ui.tsx";
import { Japanese, WordLink } from "../../words.tsx";
import { skillName, type SavedCard } from "../../contracts.ts";
import { connected, watchConnection } from "./offline.ts";
import { useCallback, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CardsIcon } from "@phosphor-icons/react/Cards";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { definition, exampleCredit, forms, referenceOf, related, type Hit } from "./lexicon.ts";
import { measureTime, useViews, type RecordActivity, type Totals } from "./activity.ts";
import { stored } from "./data.ts";
import { useWordCards, useWordStates, WordCards } from "./cards.tsx";
import { spelled } from "./spelling.ts";
import { lookupHistory, seconds } from "./learning.ts";

const heading = "mt-6 mb-2 text-sm font-medium text-subtle";
const tags = new Map([
  ["n", "Noun"],
  ["v1", "Ichidan verb"],
  ["vs", "Suru verb"],
  ["vi", "Intransitive"],
  ["vt", "Transitive"],
  ["adv", "Adverb"],
  ["adj-i", "い-adjective"],
  ["adj-na", "な-adjective"],
  ["exp", "Expression"],
  ["uk", "Usually kana"],
  ["col", "Colloquial"],
  ["abbr", "Abbreviation"],
  ["prt", "Particle"],
  ["int", "Interjection"],
  ["pn", "Pronoun"],
  ["suf", "Suffix"],
]);
const tag = (s: string) => (s.startsWith("v5") ? "Godan verb" : (tags.get(s) ?? s));

function Common() {
  return (
    <span className="rounded-full bg-oak/10 px-2 py-0.5 text-xs font-medium text-oak">Common</span>
  );
}

function Owned() {
  return (
    <span className="ui-enter flex items-center gap-1 rounded-full bg-ink/8 px-2 py-0.5 text-xs font-medium">
      <CardsIcon size={13} />カード
    </span>
  );
}

function State({ name }: { name: string | undefined }) {
  return name && (
    <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (name === "未習得" ? "bg-ink/5 text-subtle" : "bg-leaf/10 text-leaf")}>
      {name}
    </span>
  );
}

type ListProps = {
  hits: Hit[];
  query: string;
  source: string;
  record: RecordActivity;
  choose: (hit: Hit, source: string, rank: number) => void;
};

export function Results({
  hits,
  query,
  source,
  record,
  choose,
  extra,
  trackViews = true,
  offset = 0,
  card,
}: ListProps & {
  card?: string | undefined;
  trackViews?: boolean;
  offset?: number;
  extra?: (hit: Hit) => ReactNode;
}) {
  const observe = useViews(hits, query, source, trackViews ? record : undefined, offset);
  const words = useMemo(() => hits.map((hit) => spelled(hit.word)), [hits]);
  const { cards } = useWordCards(words, card);
  const state = useWordStates();
  const owned = new Set(cards.map((item) => item.word));
  return (
    <ul ref={observe}>
      {hits.map((hit, i) => {
        const { word, path } = hit;
        const aside = extra?.(hit);
        return (
          <li key={word.id + "/" + word.reading} data-rank={offset + i + 1} className={"flex items-center " + rowHighlight}>
            <Button
              variant="row"
              size="none"
              className="min-w-0 flex-1 px-1 py-3"
              onClick={() => choose(hit, source, offset + i + 1)}
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong className="font-card text-xl">{word.written}</strong>
                  {word.reading !== word.written && (
                    <span className="text-sm text-subtle">{word.reading}</span>
                  )}
                  {word.common && <Common />}
                  {!aside && <State name={state?.(word.written, word.reading)} />}
                  {owned.has(i) && <Owned />}
                </span>
                {path.length > 0 && (
                  <span className="mt-1 block text-xs text-oak">
                    {hit.surface ?? query} · {path.join(" + ")}
                  </span>
                )}
                <span lang="en" className="mt-1 block text-sm text-subtle">
                  {word.meaning}
                </span>
              </span>
              <CaretRightIcon className="text-subtle" />
            </Button>
            {aside}
          </li>
        );
      })}
    </ul>
  );
}

export function DictionaryEntry({
  hit,
  query,
  choose,
  record,
  back,
  follow,
  totals,
  clean,
  card,
  showCard,
}: Omit<ListProps, "hits" | "source"> & {
  hit: Hit;
  back: () => void;
  follow: (term: string, reading?: string) => void;
  totals: Totals | undefined;
  clean: (text: string) => string;
  card: string | undefined;
  showCard: ((card: SavedCard) => ReactNode) | undefined;
}) {
  const { word, path } = hit;
  const { written, reading, id } = word;
  const details = useQuery({
    queryKey: ["jmdict", id],
    queryFn: () => definition(id ?? 0),
    ...stored,
  });
  const compounds = useQuery({
    queryKey: ["compounds", written, id],
    queryFn: () => related(word),
    ...stored,
  });
  const online = useSyncExternalStore(watchConnection, connected);
  const personal = useQuery({
    enabled: online,
    queryKey: ["learning", "examples", written, reading],
    queryFn: () => lookupHistory({ term: written, reading }),
  });
  const timing = useCallback(
    () =>
      measureTime((durationMs) => {
        record([{ kind: "dictionaryTime", word, query, source: "entry", durationMs }]);
      }),
    [word, query, record],
  );
  const entry = details.data?.entry;
  const variants = [
    ...new Set([...(entry?.forms ?? []), ...(entry?.readings ?? [])].map((f) => f.text)),
  ].filter((text) => text !== written && text !== reading);
  const conjugations = forms(word);
  const senses = entry?.senses.filter(
    (s) =>
      (!s.onlyReadings.length || s.onlyReadings.includes(reading)) &&
      (!s.onlyForms.length || s.onlyForms.includes(written) || written === reading),
  );
  const words = useMemo(() => showCard ? [spelled(word, entry?.senses.some((sense) => sense.marks.includes("uk")))] : [], [showCard, word, entry]);
  const state = useWordStates();
  const cards = useWordCards(words, card);
  const own = cards.cards.map((item) => ({ ...item, ja: clean(item.ja), target: clean(item.target) }));
  const cardList = useRef<HTMLHeadingElement>(null);
  const sentences = new Set(own.map((item) => item.ja));
  const ownExamples = cards.isPending ? [] : personal.data?.examples.map((e) => clean(e.sentence)).filter((sentence) => !sentences.has(sentence)) ?? [];
  const examples = details.data?.examples.filter((e) => senses?.some((s) => s.number === e.sense));
  function crossReference(raw: string) {
    const ref = referenceOf(raw);
    return (
      <Button key={raw} size="sm" className="text-oak" onClick={() => follow(ref.written, ref.reading)}>
        {ref.written}
        {ref.reading && " · " + ref.reading}
      </Button>
    );
  }
  return (
    <section className="wrap-anywhere" ref={timing}>
      <div className="sticky-fade flex items-center gap-3 bg-canvas py-2 [#dictionary_&]:bg-raised">
        <BackButton aria-label="戻る" iconSize={19} className="size-10" onClick={back} />
        <h2 className="flex flex-wrap items-center gap-x-3">
          <strong className="font-card text-4xl text-oak"><WordLink detail={[written, reading]}>{written}</WordLink></strong>
          {written !== reading && <span className="text-subtle">{reading}</span>}
          {word.common && <Common />}
          <State name={state?.(written, reading)} />
        </h2>
        {own.length > 0 && (
          <Button size="sm" className="ui-enter ml-auto shrink-0 text-oak" aria-label={"カード" + own.length + "枚を見る"}
            onClick={() => cardList.current?.scrollIntoView({ block: "center", behavior: "smooth" })}>
            <CardsIcon size={16} />
            <span className="hidden sm:inline">カード</span>{own.length}枚
          </Button>
        )}
      </div>
      {path.length > 0 && (
        <p className="mb-2 text-sm text-oak">
          {hit.surface ?? query} · {path.join(" + ")}
        </p>
      )}
      {totals && (
        <p className="text-xs text-subtle">
          辞書 {totals.opens}回　一覧表示 {totals.views}回　参照 {totals.lookups}回
          {totals.duration > 0 && "　累計 " + seconds(totals.duration)}
        </p>
      )}
      {variants.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {variants.map((v) => (
            <Button size="sm" className="text-oak" key={v} onClick={() => follow(v)}>
              {v}
            </Button>
          ))}
        </div>
      )}
      {!entry && <p className="mt-4"><Japanese text={word.meaning} /></p>}
      {details.isPending && <LoadingRows rows={3} />}
      <Retry query={details}>語義・例文を再取得</Retry>
      <ol className="mt-4 space-y-4">
        {senses?.map((s) => (
          <li key={s.number} className="flex items-start gap-3">
            <span className="mt-0.5 text-sm text-oak tabular-nums">{s.number}</span>
            <div lang="en">
              <p className="text-xs text-subtle">{[...s.pos, ...s.marks].map(tag).join(" · ")}</p>
              <p><Japanese text={s.glosses.map((g) => g.text).join("; ")} /></p>
              {s.notes.map((note) => (
                <p key={note} className="text-sm text-subtle">
                  <Japanese text={note} />
                </p>
              ))}
              {([["関連", s.seeAlso], ["対義語", s.antonyms]] satisfies [string, readonly string[]][]).map(([name, words]) => words.length > 0 && (
                <div key={name} className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {name} {words.map(crossReference)}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {showCard && own.length > 0 && (
        <>
          <h3 ref={cardList} className={heading}>自分のカード</h3>
          <WordCards cards={own} show={showCard} />
        </>
      )}
      {online && <Retry query={cards}>自分のカードを再取得</Retry>}
      {!!conjugations.length && (
        <>
          <h3 className={heading}>活用・縮約形</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-panel bg-surface p-3 text-sm">
            {conjugations.map(([full, short]) => (
              <div key={full} className="contents">
                <dt className="text-subtle">{full}</dt>
                <dd><Japanese text={short} /></dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {!!examples?.length && (
        <>
          <h3 className={heading}>例文</h3>
          {examples.map((e) => (
            <div key={e.credit.id + "/" + e.sense} className="mb-4 border-l-2 border-oak/40 pl-3">
              <p className="font-card text-lg leading-loose">
                <Japanese text={e.furigana} />
              </p>
              <details
                className="text-sm"
                onToggle={(event) => {
                  if (event.currentTarget.open)
                    record([
                      { kind: "dictionaryExample", source: "tatoeba", word, query, example: e.credit.id },
                    ]);
                }}
              >
                <summary className="py-1 text-oak">英訳</summary>
                <p lang="en"><Japanese text={e.english} /></p>
              </details>
              <a
                className="inline-block py-1 text-[0.625rem] leading-4 text-subtle"
                target="_blank"
                rel="noreferrer"
                href={"https://tatoeba.org/en/sentences/show/" + e.credit.id}
              >
                {exampleCredit(e)}
              </a>
            </div>
          ))}
        </>
      )}
      {(!!ownExamples.length || !!personal.data?.history.length) && (
        <>
          <h3 className={heading}>自分の用例・復習</h3>
          {personal.data?.history.map((h) => (
            <p key={h.skill} className="text-sm text-subtle">
              {skillName(h.skill)}　正解 {h.passed} / {h.total}
            </p>
          ))}
          {ownExamples.map((sentence) => (
            <p key={sentence} className="mt-2 font-card text-lg">
              <Japanese text={sentence} />
            </p>
          ))}
        </>
      )}
      {online && <Retry query={personal}>自分の用例を再取得</Retry>}
      {!!compounds.data?.length && (
        <>
          <h3 className={heading}>同じ漢字を使う言葉</h3>
          <Results hits={compounds.data} query={query} choose={choose} record={record} source="compound" card={card} />
        </>
      )}
      <Retry query={compounds}>関連語を再取得</Retry>
    </section>
  );
}
