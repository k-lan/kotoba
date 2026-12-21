import { LoadingRows } from "../../ui.tsx";
import { api } from "../../contracts.ts";
import { connected, watchConnection } from "./offline.ts";
import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { definition, exampleCredit, forms, referenceOf, related, type Hit } from "./lexicon.ts";
import { measureTime, useViews, type RecordActivity, type Totals } from "./activity.ts";
import { post, seconds, skill } from "./learning.ts";

const heading = "mt-6 mb-2 text-sm font-medium text-neutral-400";
const link = "rounded-lg bg-white/8 px-2.5 py-1.5 text-sm text-emerald-200 hover:bg-white/15";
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
    <span
      className="rounded-md bg-emerald-300/10 px-1.5 py-0.5 text-xs font-medium text-emerald-200"
      title="JMdict priority"
    >
      Common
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
}: ListProps & {
  trackViews?: boolean;
  extra?: (hit: Hit) => ReactNode;
}) {
  const observe = useViews(hits, query, source, trackViews ? record : undefined);
  return (
    <ul className="divide-y divide-white/8" ref={observe}>
      {hits.map((hit, i) => {
        const { word, path } = hit;
        return (
          <li key={word.id + "/" + word.reading} data-rank={i + 1} className="flex items-center">
            <button
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1 py-3 text-left hover:bg-white/5"
              onClick={() => choose(hit, source, i + 1)}
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong className="text-xl">{word.written}</strong>
                  {word.reading !== word.written && (
                    <span className="text-sm text-neutral-400">{word.reading}</span>
                  )}
                  {word.common && <Common />}
                </span>
                {path.length > 0 && (
                  <span className="mt-1 block text-xs text-emerald-200">
                    {hit.surface ?? query} · {path.join(" + ")}
                  </span>
                )}
                <span lang="en" className="mt-1 block text-sm text-neutral-300">
                  {word.meaning}
                </span>
              </span>
              <CaretRightIcon className="text-neutral-500" />
            </button>
            {extra?.(hit)}
          </li>
        );
      })}
    </ul>
  );
}

type Insight = {
  examples: { sentence: string }[];
  history: { skill: string; passed: number; total: number }[];
};

export function DictionaryEntry({
  hit,
  query,
  choose,
  record,
  back,
  follow,
  totals,
  clean,
}: Omit<ListProps, "hits" | "source"> & {
  hit: Hit;
  back: () => void;
  follow: (term: string, reading?: string) => void;
  totals: Totals | undefined;
  clean: (text: string) => string;
}) {
  const { word, path } = hit;
  const { written, reading, id } = word;
  const details = useQuery({
    queryKey: ["jmdict", id],
    queryFn: () => definition(id ?? 0),
    staleTime: Infinity,
    networkMode: "always",
  });
  const compounds = useQuery({
    queryKey: ["compounds", written, id],
    queryFn: () => related(word),
    staleTime: Infinity,
    networkMode: "always",
  });
  const online = useSyncExternalStore(watchConnection, connected);
  const personal = useQuery({
    enabled: online,
    queryKey: ["learning", "examples", written, reading],
    queryFn: () => post<Insight>(api.word, { term: written, reading }),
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
  const examples = details.data?.examples.filter((e) => senses?.some((s) => s.number === e.sense));
  function crossReference(raw: string) {
    const ref = referenceOf(raw);
    return (
      <button key={raw} className={link} onClick={() => follow(ref.written, ref.reading)}>
        {ref.written}
        {ref.reading && " · " + ref.reading}
      </button>
    );
  }
  return (
    <section className="wrap-anywhere" ref={timing}>
      <div className="sticky top-0 z-10 flex items-center gap-3 bg-neutral-900 py-2">
        <button
          aria-label="戻る"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10"
          onClick={back}
        >
          <CaretLeftIcon size={19} />
        </button>
        <h2 className="flex flex-wrap items-center gap-x-3">
          <strong className="text-3xl">{written}</strong>
          {written !== reading && <span className="text-neutral-300">{reading}</span>}
          {word.common && <Common />}
        </h2>
      </div>
      {path.length > 0 && (
        <p className="mb-2 text-sm text-emerald-200">
          {hit.surface ?? query} · {path.join(" + ")}
        </p>
      )}
      {totals && (
        <p className="text-xs text-neutral-400">
          辞書 {totals.opens}回　一覧表示 {totals.views}回　参照 {totals.lookups}回
          {totals.duration > 0 && "　累計 " + seconds(totals.duration)}
        </p>
      )}
      {variants.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {variants.map((v) => (
            <button className={link} key={v} onClick={() => follow(v)}>
              {v}
            </button>
          ))}
        </div>
      )}
      {!entry && <p className="mt-4">{word.meaning}</p>}
      {details.isPending && <LoadingRows rows={3} />}
      {details.error && (
        <button className={link} onClick={() => void details.refetch()}>
          語義・例文を再取得
        </button>
      )}
      <ol className="ui-enter mt-4 space-y-4">
        {senses?.map((s) => (
          <li key={s.number} className="flex items-start gap-3">
            <span className="mt-0.5 text-sm text-emerald-200 tabular-nums">{s.number}</span>
            <div lang="en">
              <p className="text-xs text-neutral-400">{[...s.pos, ...s.marks].map(tag).join(" · ")}</p>
              <p>{s.glosses.map((g) => g.text).join("; ")}</p>
              {s.notes.map((note) => (
                <p key={note} className="text-sm text-neutral-400">
                  {note}
                </p>
              ))}
              {s.seeAlso.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  関連 {s.seeAlso.map(crossReference)}
                </div>
              )}
              {s.antonyms.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  対義語 {s.antonyms.map(crossReference)}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!!conjugations.length && (
        <>
          <h3 className={heading}>活用・縮約形</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl bg-white/5 p-3 text-sm">
            {conjugations.map(([full, short]) => (
              <div key={full} className="contents">
                <dt className="text-neutral-400">{full}</dt>
                <dd>{short}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {!!examples?.length && (
        <>
          <h3 className={heading}>例文</h3>
          {examples.map((e) => (
            <div key={e.credit.id + "/" + e.sense} className="mb-4 border-l-2 border-emerald-200/40 pl-3">
              <p className="text-lg leading-loose">
                {e.furigana.map((part, i) =>
                  part.reading ? (
                    <ruby key={i}>
                      {part.text}
                      <rt>{part.reading}</rt>
                    </ruby>
                  ) : (
                    part.text
                  ),
                )}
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
                <summary className="cursor-pointer py-1 text-emerald-200">英訳</summary>
                <p lang="en">{e.english}</p>
              </details>
              <a
                className="inline-block py-1 text-[0.625rem] leading-4 text-neutral-400"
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
      {(!!personal.data?.examples.length || !!personal.data?.history.length) && (
        <>
          <h3 className={heading}>自分の用例・復習</h3>
          {personal.data?.history.map((h) => (
            <p key={h.skill} className="text-sm text-neutral-300">
              {skill(h.skill)}　正解 {h.passed} / {h.total}
            </p>
          ))}
          {personal.data?.examples.map((e) => (
            <p key={e.sentence} className="mt-2 text-lg">
              {clean(e.sentence)}
            </p>
          ))}
        </>
      )}
      {online && personal.error && (
        <button className={link} onClick={() => void personal.refetch()}>
          自分の用例を再取得
        </button>
      )}
      {!!compounds.data?.length && (
        <>
          <h3 className={heading}>同じ漢字を使う言葉</h3>
          <Results hits={compounds.data} query={query} choose={choose} record={record} source="compound" />
        </>
      )}
      {compounds.error && (
        <button className={link} onClick={() => void compounds.refetch()}>
          関連語を再取得
        </button>
      )}
    </section>
  );
}
