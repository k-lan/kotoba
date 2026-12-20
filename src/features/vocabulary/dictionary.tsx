import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRightIcon } from "@phosphor-icons/react/ArrowUpRight";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/ClockCounterClockwise";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { XIcon } from "@phosphor-icons/react/X";
import { commonWords, initials, loadPage, pageFor, prefixes, search, unique, type Hit } from "./lexicon.ts";
import { DictionaryEntry, Results } from "./dictionary-entry.tsx";
import { useActivity, type Totals } from "./activity.ts";
import { pill } from "./learning.ts";
import { Select } from "../../ui.tsx";

type Props = {
  card: string | undefined;
  initial: string;
  initialHit: Hit | undefined;
  session: string;
  source: string;
  clean: (text: string) => string;
};
const date = (at: number) =>
  new Date(at).toLocaleString("ja-JP", {
    year: "2-digit",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const clicks = (word: Totals) => word.lookups + word.opens + word.external;
const muted = "py-4 text-center text-sm text-neutral-400";
const retry = "my-2 text-sm text-red-200 underline";
const tabs = ["検索履歴", "最近見た単語", "回数順", "単語一覧"];

function useDictionaryResults(query: string, tab: string, section: string, commonOnly: boolean, limit: number) {
  const terms = useQuery({
    queryKey: ["jmdictSearch", query],
    queryFn: () => search(query),
    enabled: !!query,
    staleTime: Infinity,
  });
  const browsing = !query && tab === "単語一覧";
  const byReading = browsing && section !== "頻出語";
  const directory = useQuery({
    queryKey: ["jmdictInitials"],
    queryFn: initials,
    enabled: browsing,
    staleTime: Infinity,
  });
  const page = pageFor(byReading ? section : query);
  const heads = useQuery({
    queryKey: ["headwords", page],
    queryFn: () => loadPage(page),
    staleTime: Infinity,
    enabled: byReading || /^[ぁ-ヿ\p{Script=Han}]/u.test(query.normalize("NFKC")),
  });
  const common = useQuery({
    queryKey: ["jmdictCommon"],
    queryFn: commonWords,
    staleTime: Infinity,
    enabled: browsing && !byReading,
  });
  const hits = useMemo(() => {
    if (byReading) return prefixes(heads.data ?? [], section, true);
    if (browsing) return common.data?.map((word) => ({ word, path: [] })) ?? [];
    if (!query) return [];
    return unique([...(terms.data ?? []), ...prefixes(heads.data ?? [], query)]).filter(
      (h) => !commonOnly || h.word.common,
    );
  }, [query, common.data, heads.data, terms.data, browsing, byReading, section, commonOnly]);
  const visible = useMemo(() => hits.slice(0, limit), [hits, limit]);
  return { terms, browsing, byReading, directory, heads, common, hits, visible };
}

export default function Dictionary({ card, initial, initialHit, session, source, clean }: Props) {
  const { history, save, record } = useActivity(session, source, card);
  const [text, type] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [tab, select] = useState("検索履歴");
  const [section, browse] = useState("頻出語");
  const [limit, extend] = useState(40);
  const [stack, navigate] = useState<Hit[]>(initialHit ? [initialHit] : []);
  const current = stack.at(-1);
  const [commonOnly, filter] = useState(false);
  const [pending, wait] = useState(false);
  const timer = useRef<number>(undefined);
  const composing = useRef(false);
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement | null>(null);
  const positions = useRef<number[]>([]);
  const restore = useRef(0);
  const viewport = useCallback((node: HTMLDivElement) => {
    scroll.current = node;
    node.scrollTop = restore.current;
    restore.current = 0;
    return () => {
      scroll.current = null;
    };
  }, []);
  const [failed, fail] = useState(false);
  const [revision, update] = useState(0);
  const mount = useCallback(() => {
    if (initial && !initialHit) record([{ kind: "dictionarySearch", source, query: initial }]);
    return () => {
      window.clearTimeout(timer.current);
      request.current++;
    };
  }, [initial, initialHit, record, source]);
  const { terms, browsing, byReading, directory, heads, common, hits, visible } =
    useDictionaryResults(query, tab, section, commonOnly, limit);
  const words = history.data?.words ?? [];
  const past = tab === "回数順" ? words.toSorted((a, b) => clicks(b) - clicks(a)) : words;
  const searches = history.data?.queries ?? [];
  const recent = tab === "検索履歴";
  const list = browsing || !!query;
  const count = list ? hits.length : recent ? searches.length : past.length;

  function submit(value: string, origin: string) {
    window.clearTimeout(timer.current);
    request.current++;
    const term = value.trim();
    type(term);
    setQuery(term);
    filter(false);
    extend(40);
    fail(false);
    wait(false);
    positions.current = [];
    navigate([]);
    update((n) => n + 1);
    if (term) record([{ kind: "dictionarySearch", source: origin, query: term }]);
  }
  function edit(value: string) {
    window.clearTimeout(timer.current);
    request.current++;
    type(value);
    if (!value.trim()) return submit("", source);
    wait(true);
    if (!composing.current) timer.current = window.setTimeout(() => submit(value, source), 500);
  }
  function choose(hit: Hit, via: string, rank: number) {
    record([
      {
        kind: "dictionaryOpen",
        source: via,
        query,
        word: hit.word,
        path: hit.path,
        rank,
        parent: current?.word.id,
      },
    ]);
    positions.current.push(scroll.current?.scrollTop ?? 0);
    navigate((previous) => [...previous, hit]);
    input.current?.blur();
  }
  function back() {
    request.current++;
    fail(false);
    restore.current = positions.current.pop() ?? 0;
    navigate((s) => s.slice(0, -1));
  }
  async function follow(term: string, reading?: string) {
    const token = ++request.current;
    const via = current ? "reference" : "history";
    fail(false);
    try {
      const found = await search(term);
      if (token !== request.current) return;
      const match = reading
        ? found.find((h) => h.word.reading === reading)
        : found.length === 1
          ? found[0]
          : undefined;
      if (match) choose(match, via, found.indexOf(match) + 1);
      else submit(term, via);
    } catch {
      if (token === request.current) fail(true);
    }
  }
  return (
    <div ref={mount} className="flex h-full flex-col">
      <form
        role="search"
        className="flex items-center gap-1 rounded-2xl bg-surface px-1.5 [#dictionary_&]:bg-white/8 focus-within:ring-1 focus-within:ring-emerald-200/60"
        onSubmit={(event) => {
          event.preventDefault();
          if (composing.current) return;
          if (!pending && text.trim() === query && !current && visible[0] && query) {
            if (!terms.data?.some((hit) => hit.surface)) choose(visible[0], "enter", 1);
          } else submit(text, source);
        }}
      >
        <button
          type="submit"
          aria-label="検索"
          className="grid size-10 shrink-0 place-items-center text-emerald-200"
        >
          <MagnifyingGlassIcon size={21} />
        </button>
        <input
          ref={input}
          autoFocus={!initial && matchMedia("(pointer: fine)").matches}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-12 min-w-0 flex-1 text-base outline-none"
          aria-label="辞書を検索"
          value={text}
          placeholder="日本語・読み・ローマ字・英語"
          maxLength={100}
          enterKeyHint="search"
          onCompositionStart={() => {
            composing.current = true;
            window.clearTimeout(timer.current);
          }}
          onCompositionEnd={(e) => {
            composing.current = false;
            edit(e.currentTarget.value);
          }}
          onChange={(e) => edit(e.target.value)}
        />
        {(text || current) && (
          <button
            type="button"
            aria-label="検索をクリア"
            className="grid size-10 shrink-0 place-items-center"
            onClick={() => {
              submit("", source);
              input.current?.focus();
            }}
          >
            <XIcon size={16} />
          </button>
        )}
      </form>
      {save.isError && (
        <button className={retry} onClick={() => save.variables && save.mutate(save.variables)}>
          履歴の保存を再試行
        </button>
      )}
      {history.error && (
        <button className={retry} onClick={() => void history.refetch()}>
          履歴を再取得
        </button>
      )}
      {failed && (
        <p role="alert" className="text-red-200">
          読み込めませんでした。もう一度選択してください。
        </p>
      )}
      <div
        className="mt-2 min-h-40 flex-1 [#dictionary_&]:h-[min(60dvh,580px)] [#dictionary_&]:flex-none overflow-y-auto overscroll-contain pr-1"
        ref={viewport}
        key={revision + "/" + tab + "/" + section + "/" + stack.length + "/" + commonOnly}
      >
        {pending ? (
          <p className={muted}>検索中…</p>
        ) : current ? (
          <DictionaryEntry
            hit={current}
            query={query}
            record={record}
            choose={choose}
            follow={follow}
            clean={clean}
            totals={words.find((w) => w.lemma === current.word.written && w.reading === current.word.reading)}
            back={back}
          />
        ) : (
          <>
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1.5 bg-canvas py-2 [#dictionary_&]:bg-neutral-900">
              {query ? (
                <>
                  <button
                    className={pill}
                    onClick={() => {
                      submit("", source);
                      select("検索履歴");
                    }}
                    aria-label="履歴"
                  >
                    <ClockCounterClockwiseIcon size={18} />
                  </button>
                  <button
                    className={pill}
                    aria-pressed={commonOnly}
                    onClick={() => {
                      filter(!commonOnly);
                      extend(40);
                    }}
                  >
                    頻出語のみ
                  </button>
                </>
              ) : (
                tabs.map((t) => (
                  <button
                    key={t}
                    className={pill + " !px-3 !text-xs"}
                    aria-pressed={tab === t}
                    onClick={() => {
                      request.current++;
                      select(t);
                      extend(40);
                    }}
                  >
                    {t}
                  </button>
                ))
              )}
              <span className="ml-auto text-xs text-neutral-400" role="status">
                {count.toLocaleString()}件
              </span>
            </div>
            {browsing && (
              <div className="flex items-center gap-2 py-1 text-sm text-neutral-400">
                <Select
                  label="読みの先頭"
                  value={section}
                  options={["頻出語", ...(directory.data ?? [])]}
                  disabled={!directory.data}
                  onValueChange={(value) => {
                    browse(value);
                    extend(40);
                  }}
                />
                {directory.error ? (
                  <button className={retry} onClick={() => void directory.refetch()}>
                    五十音を再取得
                  </button>
                ) : byReading ? (
                  "「" + section + "」で始まる読み"
                ) : (
                  "JMdict の優先語"
                )}
              </div>
            )}
            {list ? (
              <>
                {query && terms.error && (
                  <button className={retry} onClick={() => void terms.refetch()}>
                    検索を再試行
                  </button>
                )}
                {heads.error && (
                  <button className={retry} onClick={() => void heads.refetch()}>
                    前方一致を再取得
                  </button>
                )}
                {browsing && common.error && (
                  <button className={retry} onClick={() => void common.refetch()}>
                    頻出語を再取得
                  </button>
                )}
                {(query && terms.isPending) || (browsing && (byReading ? heads.isPending : common.isPending)) ? (
                  <p className={muted}>読み込み中…</p>
                ) : (
                  <Results
                    key={query}
                    hits={visible}
                    query={query}
                    source={byReading ? "directory" : browsing ? "common" : "results"}
                    record={record}
                    choose={choose}
                  />
                )}
                {query && terms.data && !count && !heads.isFetching && (
                  <p className={muted}>該当する単語がありません</p>
                )}
              </>
            ) : !history.data ? (
              <p className={muted}>{history.isPending && "読み込み中…"}</p>
            ) : !count ? (
              <div className="mt-12 text-center">
                <ClockCounterClockwiseIcon className="mx-auto mb-3 text-neutral-500" size={32} />
                <p className="text-sm text-neutral-400">
                  {recent ? "検索した言葉がここに残ります" : "調べた単語がここに残ります"}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {["食べちゃった", "あめ", "rain"].map((q) => (
                    <button key={q} className={pill} onClick={() => submit(q, "suggestion")}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-white/8">
                {recent
                  ? searches.slice(0, limit).map((s) => (
                      <li key={s.query}>
                        <button
                          className="flex min-h-15 w-full items-center gap-3 px-1 text-left"
                          onClick={() => submit(s.query, "history")}
                        >
                          <ClockCounterClockwiseIcon size={18} className="shrink-0 text-neutral-400" />
                          <span className="min-w-0 flex-1 wrap-anywhere">{s.query}</span>
                          <span className="text-right text-xs text-neutral-400">
                            {s.total}回<br />
                            {date(s.last)}
                          </span>
                          <ArrowUpRightIcon />
                        </button>
                      </li>
                    ))
                  : past.slice(0, limit).map((w) => (
                      <li key={w.lemma + "/" + w.reading}>
                        <button
                          className="flex w-full items-center gap-2 px-1 py-3 text-left"
                          onClick={() => void follow(w.lemma, w.reading)}
                        >
                          <span className="min-w-0 flex-1 wrap-anywhere">
                            <span className="text-lg">{w.lemma}</span>{" "}
                            <span className="text-sm text-neutral-400">{w.reading !== w.lemma && w.reading}</span>
                            <span className="block text-xs text-neutral-400">
                              辞書 {w.opens}回 · 参照 {w.lookups}回
                              {w.external > 0 && " · 外部 " + w.external + "回"}
                            </span>
                          </span>
                          <span className="text-right text-xs text-neutral-400">
                            <strong className="text-emerald-200">{clicks(w)}回</strong>
                            <br />
                            {date(w.last)}
                          </span>
                        </button>
                      </li>
                    ))}
              </ul>
            )}
            {count > limit && (
              <button className={pill + " my-2 w-full"} onClick={() => extend((n) => n + 40)}>
                もっと見る
              </button>
            )}
          </>
        )}
      </div>
      <footer className="mt-2 flex flex-wrap items-center justify-between gap-x-2 border-t border-white/8 pt-1 text-[0.625rem] leading-4 text-neutral-400 [&>a]:min-w-6 [&>a]:py-1">
        <a href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">
          JMdict © EDRDG · CC BY-SA 4.0
        </a>
        <a href="https://creativecommons.org/licenses/by/2.0/fr/" target="_blank" rel="noreferrer">
          Tatoeba · CC BY 2.0 FR
        </a>
        <a href="/assets/heads/credits.txt" target="_blank" rel="noreferrer">
          出典
        </a>
      </footer>
    </div>
  );
}
