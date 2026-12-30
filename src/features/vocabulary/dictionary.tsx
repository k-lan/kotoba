import { connected, prepareDictionary, watchConnection, type Download } from "./offline.ts";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SavedCard } from "../../contracts.ts";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRightIcon } from "@phosphor-icons/react/ArrowUpRight";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/ClockCounterClockwise";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { XIcon } from "@phosphor-icons/react/X";
import { commonWords, initials, loadPage, pageFor, prefixes, search, unique, type Hit } from "./lexicon.ts";
import { DictionaryEntry, Results } from "./dictionary-entry.tsx";
import { useActivity, type Totals } from "./activity.ts";
import { stored } from "./data.ts";
import { dictionaryTabs } from "./loading.tsx";
import { Button, Choices, Crossfade, ListRow, LoadingRows, Placeholder, Retry, Select, smoothly, Toggle, useSearchQuery } from "../../ui.tsx";

type Props = {
  card?: string | undefined;
  initial?: string;
  initialHit?: Hit | undefined;
  session: string;
  source: string;
  clean: (text: string) => string;
  showCard?: ((card: SavedCard) => ReactNode) | undefined;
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
const muted = "py-4 text-center text-sm text-subtle";

function useDictionaryResults(query: string, tab: string, section: string, commonOnly: boolean, limit: number) {
  const terms = useQuery({
    queryKey: ["jmdictSearch", query],
    queryFn: () => search(query),
    enabled: !!query,
    ...stored,
  });
  const browsing = !query && tab === "単語一覧";
  const byReading = browsing && section !== "頻出語";
  const directory = useQuery({
    queryKey: ["jmdictInitials"],
    queryFn: initials,
    enabled: browsing,
    ...stored,
  });
  const page = pageFor(byReading ? section : query);
  const heads = useQuery({
    queryKey: ["headwords", page],
    queryFn: () => loadPage(page),
    ...stored,
    enabled: byReading || /^[ぁ-ヿ\p{Script=Han}]/u.test(query.normalize("NFKC")),
  });
  const common = useQuery({
    queryKey: ["jmdictCommon"],
    queryFn: commonWords,
    ...stored,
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

export default function Dictionary({ card, initial = "", initialHit, session, source, clean, showCard }: Props) {
  const online = useSyncExternalStore(watchConnection, connected);
  const [download, progress] = useState<Download>();
  const [retryDownload, retryInstall] = useState(0);
  useEffect(function prepareOfflineDictionary() {
    return prepareDictionary(progress);
  }, [online, retryDownload]);
  const [text, type] = useState(initial);
  const [query, ask] = useSearchQuery(initial.trim());
  const [tab, select] = useState("検索履歴");
  const [section, browse] = useState("頻出語");
  const [limit, extend] = useState(40);
  const [stack, navigate] = useState<Hit[]>(initialHit ? [initialHit] : []);
  const current = stack.at(-1);
  const { history, save, record } = useActivity(session, source, card, online && !query && !current && tab !== "単語一覧");
  const [commonOnly, filter] = useState(false);
  const [recordPending, deferRecord] = useState(false);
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
  const view = revision + "/" + tab + "/" + section + "/" + stack.length;
  const views = useRef({ view, moved: false });
  if (views.current.view !== view) views.current = { view, moved: true };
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

  function remember(term: string, origin: string) {
    window.clearTimeout(timer.current);
    deferRecord(false);
    if (term) record([{ kind: "dictionarySearch", source: origin, query: term }]);
  }
  function submit(value: string, origin: string, typing = false) {
    window.clearTimeout(timer.current);
    request.current++;
    const term = value.trim();
    type(typing ? value : term);
    ask(term);
    filter(false);
    extend(40);
    fail(false);
    positions.current = [];
    navigate([]);
    if (scroll.current) scroll.current.scrollTop = 0;
    if (!typing) update(n => n + 1);
    if (!typing || !term) return remember(term, origin);
    deferRecord(true);
    if (!composing.current) timer.current = window.setTimeout(() => remember(term, origin), 500);
  }
  function choose(hit: Hit, via: string, rank: number) {
    if (recordPending && !composing.current) remember(query, source);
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
    smoothly(() => navigate((previous) => [...previous, hit]));
    input.current?.blur();
  }
  function back() {
    request.current++;
    fail(false);
    restore.current = positions.current.pop() ?? 0;
    smoothly(() => navigate((s) => s.slice(0, -1)));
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
        className="flex items-center gap-1 rounded-full bg-surface px-1.5 -outline-offset-[1.5px] outline-oak focus-within:outline-[1.5px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (composing.current) return;
          if (!current && visible[0] && query && !terms.isPending) {
            if (!terms.data?.some((hit) => hit.surface)) choose(visible[0], "enter", 1);
            else if (recordPending) remember(query, source);
          } else submit(text, source);
        }}
      >
        <Button
          type="submit"
          aria-label="検索"
          variant="ghost"
          size="icon"
          className="size-10 text-oak"
        >
          <MagnifyingGlassIcon size={21} />
        </Button>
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
            submit(e.currentTarget.value, source, true);
          }}
          onChange={(e) => submit(e.target.value, source, true)}
        />
        {(text || current) && (
          <Button
            type="button"
            aria-label="検索をクリア"
            variant="ghost"
            size="icon"
            className="size-10"
            onClick={() => {
              submit("", source);
              input.current?.focus();
            }}
          >
            <XIcon size={16} />
          </Button>
        )}
      </form>
      <Retry className="my-1" query={{ error: save.error, refetch: () => save.variables && save.mutate(save.variables) }}>履歴の保存を再試行</Retry>
      {online && !list && !current && <Retry className="my-1" query={history}>履歴を再取得</Retry>}
      {failed && (
        <p role="alert" className="text-danger">
          読み込めませんでした。もう一度選択してください。
        </p>
      )}
      <div
        className={(views.current.moved ? "ui-enter " : "") + "mt-2 -mr-1 -ml-2 min-h-40 flex-1 [#dictionary_&]:min-h-20"}
        key={view}
      >
        <div ref={viewport} className="scroll-fade-end h-full overflow-y-auto overscroll-contain px-2 [scrollbar-gutter:stable]">
        {current ? (
          <DictionaryEntry
            hit={current}
            query={query}
            record={record}
            choose={choose}
            follow={follow}
            clean={clean}
            card={card}
            showCard={showCard}
            totals={words.find((w) => w.lemma === current.word.written && w.reading === current.word.reading)}
            back={back}
          />
        ) : (
          <>
            <div className="sticky-fade flex flex-wrap items-center gap-1.5 bg-canvas py-2 [#dictionary_&]:bg-raised">
              {query ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      submit("", source);
                      select("検索履歴");
                    }}
                    aria-label="履歴"
                  >
                    <ClockCounterClockwiseIcon size={18} />
                  </Button>
                  <Toggle
                    pressed={commonOnly}
                    onPressedChange={() => {
                      filter(!commonOnly);
                      extend(40);
                      if (scroll.current) scroll.current.scrollTop = 0;
                    }}
                  >
                    頻出語のみ
                  </Toggle>
                </>
              ) : (
                <Choices
                  label="表示"
                  value={tab}
                  options={dictionaryTabs}
                  itemClassName="text-xs"
                  onChange={(t) => {
                    request.current++;
                    smoothly(() => {
                      select(t);
                      extend(40);
                    });
                  }}
                />
              )}
              <span className="ml-auto min-w-16 text-right text-xs text-subtle" role="status">
                <Placeholder text="0件" pending={!list && online && history.isPending}>{count.toLocaleString()}件</Placeholder>
              </span>
            </div>
            {browsing && (
              <div className="flex items-center gap-2 py-1 text-sm text-subtle">
                <Select
                  label="読みの先頭"
                  value={section}
                  options={["頻出語", ...(directory.data ?? [])]}
                  disabled={!directory.data}
                  onValueChange={(value) => {
                    smoothly(() => {
                      browse(value);
                      extend(40);
                    });
                  }}
                />
                {directory.error ? (
                  <Retry className="my-1" query={directory}>五十音を再取得</Retry>
                ) : byReading ? (
                  "「" + section + "」で始まる読み"
                ) : (
                  "JMdict の優先語"
                )}
              </div>
            )}
            {list ? (
              <>
                {query && <Retry className="my-1" query={terms}>検索を再試行</Retry>}
                <Retry className="my-1" query={heads}>前方一致を再取得</Retry>
                {browsing && <Retry className="my-1" query={common}>頻出語を再取得</Retry>}
                <Crossfade pending={(!!query && terms.isPending) || (browsing && (byReading ? heads.isPending : common.isPending))} loading={<LoadingRows tall />}>
                  <Results
                    key={query}
                    hits={visible}
                    query={query}
                    source={byReading ? "directory" : browsing ? "common" : "results"}
                    record={record}
                    trackViews={!recordPending}
                    choose={choose}
                    card={card}
                  />
                </Crossfade>
                {query && terms.data && !count && !heads.isFetching && (
                  <p className={muted}>該当する単語がありません</p>
                )}
              </>
            ) : (
              <Crossfade pending={online && history.isPending} loading={<LoadingRows />}>
              {!history.data ? (
              !online ? (
                <p className={muted}>オフラインでも検索できます。履歴は接続時に同期します。</p>
              ) : null
            ) : !count ? (
              <div className="mt-12 text-center">
                <ClockCounterClockwiseIcon className="mx-auto text-subtle" size={32} />
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {["食べちゃった", "あめ", "rain"].map((q) => (
                    <Button key={q} size="sm" onClick={() => submit(q, "suggestion")}>
                      {q}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <ul>
                {recent
                  ? searches.slice(0, limit).map((s) => (
                      <ListRow key={s.query} className="min-h-15 gap-3 px-1" onClick={() => submit(s.query, "history")}>
                        <ClockCounterClockwiseIcon size={18} className="shrink-0 text-subtle" />
                        <span className="min-w-0 flex-1 wrap-anywhere">{s.query}</span>
                        <span className="text-right text-xs text-subtle">
                          {s.total}回<br />
                          {date(s.last)}
                        </span>
                        <ArrowUpRightIcon />
                      </ListRow>
                    ))
                  : past.slice(0, limit).map((w) => (
                      <ListRow key={w.lemma + "/" + w.reading} className="px-1 py-3" onClick={() => void follow(w.lemma, w.reading)}>
                        <span className="min-w-0 flex-1 wrap-anywhere">
                          <span className="font-card text-lg">{w.lemma}</span>{" "}
                          <span className="text-sm text-subtle">{w.reading !== w.lemma && w.reading}</span>
                          <span className="block text-xs text-subtle">
                            辞書 {w.opens}回 · 参照 {w.lookups}回
                            {w.external > 0 && " · 外部 " + w.external + "回"}
                          </span>
                        </span>
                        <span className="text-right text-xs text-subtle">
                          <strong className="text-leaf">{clicks(w)}回</strong>
                          <br />
                          {date(w.last)}
                        </span>
                      </ListRow>
                    ))}
              </ul>
            )}
              </Crossfade>
            )}
            {count > limit && (
              <Button size="sm" className="my-2 w-full" onClick={() => extend((n) => n + 40)}>
                もっと見る
              </Button>
            )}
          </>
        )}
        </div>
      </div>
      <div className="min-h-5 text-center text-xs leading-5 text-subtle">
        {!online ? "オフライン · 履歴は接続時に同期" : download === "error" ? (
          <button className="underline" onClick={() => retryInstall(n => n + 1)}>オフライン辞書の保存を再試行</button>
        ) : download === "ready" ? "オフラインで利用可能" : typeof download === "number" ?
          "オフライン辞書を保存中 · " + download + "%" : null}
      </div>
      <footer className="mt-2 flex flex-wrap items-center justify-between gap-x-2 pt-1 text-[0.625rem] leading-4 text-subtle [&>a]:min-w-6 [&>a]:py-1 [&>a]:transition-colors [&>a]:hover:text-ink">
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
