import { api } from "../../contracts.ts";
import { type ReactNode, useCallback, useDeferredValue, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Crossfade,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
  Placeholder,
  RollingNumber,
  smoothly,
  ToggleGroup,
  ToggleGroupItem,
} from "../../ui.tsx";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/BookmarkSimple";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/ClockCounterClockwise";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/SlidersHorizontal";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { coverage } from "./coverage.ts";
import { indexWords, wordsQuery, hidden, normalize, type Choice, type Word } from "./data.ts";
import { directory, expressionsQuery, key, post as send } from "./directory.ts";
import { useTranslation } from "./translator.tsx";
import type { Hit } from "./lexicon.ts";
import { useRecorder } from "./activity.ts";
import { useVocabulary } from "./queries.ts";
import { searchWords } from "./search.ts";
import { Entry } from "./explorer.tsx";
import { NotesLoading, WordsLoading, wordExample, wordRow, wordSource, wordTitle } from "./loading.tsx";
import { detail, post, seconds, type Access } from "./learning.ts";


const japanese = /[ぁ-ヿ\p{Script=Han}]/u;
const day = new Intl.DateTimeFormat("ja-JP", { month: "short", day: "numeric" });
const filters = {
  状態: ["すべて", "未習得", "学習中", "習得済み", "聞き取り"],
  習熟度: ["すべての習熟度", "苦手", "要確認", "安定", "学習中", "未評価"],
  並べ替え: ["標準", "最近", "時間が長い順", "ミスが多い順"],
};

export function Words({
  openEntry,
  browse,
  query: external,
  ...access
}: Access & {
  openEntry: (text: string, hit: Hit) => void;
  browse: ((view: string) => void) | undefined;
  query?: string;
}) {
  const [typed, setText] = useState("");
  const text = external ?? typed;
  const input = useDeferredValue(text).trim();
  const query = normalize(input);
  const { data, error, stats, variants, keys } = useVocabulary();
  const history = useQuery(expressionsQuery);
  const expressions = useMemo(
    () => directory(data?.bySpelling ?? new Map(), history.data ?? []).terms,
    [data, history.data],
  );
  const { record, save } = useRecorder(access.session, "vocabulary");
  const client = useQueryClient();
  const terms = useQuery({
    queryKey: ["vocabularySearch", input],
    enabled: !!data && query.length <= 100 && (query.length > 1 || /\p{Script=Han}/u.test(query)),
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 350));
      signal.throwIfAborted();
      const [{ search }, { Results }] = await Promise.all([import("./lexicon.ts"), import("./dictionary-entry.tsx")]);
      const found = { hits: await search(input), Results };
      signal.throwIfAborted();
      smoothly(() => client.setQueryData(["vocabularySearch", input], found));
      return found;
    },
  });
  const Results = terms.data?.Results;
  const searched = useCallback(() => {
    record([{ kind: "dictionarySearch", source: "vocabulary", query: input }]);
  }, [input, record]);
  const progress = stats.data;
  const counts = useMemo(() => coverage(data?.words ?? [], progress, keys), [data, progress, keys]);
  const ready = !!(data && progress && keys);
  const waiting = !error && (!data || stats.isPending || variants.isPending);
  const [restore, setRestore] = useState("");
  const [lastHidden, remember] = useState<Word>();
  const update = useMutation({
    mutationFn: (change: { id: string; choice: Choice }) => post(api.wordChoice, change),
    onSuccess: (_, change) => {
      smoothly(() => {
        remember(change.choice === "exclude" ? data?.words.find(w => w.id === change.id) : undefined);
        select(undefined);
      });
      client.setQueryData(wordsQuery.queryKey, previous => previous && indexWords(
        previous.words.map(item => item.id === change.id ? { ...item, choice: change.choice } : item),
      ));
    },
  });
  const pieces = terms.data?.hits.filter((hit) => hit.surface).length ?? 0;
  const phrase =
    input.length <= 1000 && (japanese.test(input) ? pieces > 1 || input.length > 100 : /\S\s+\S/.test(input))
      ? input
      : "";
  const translation = useTranslation(phrase);
  const keep = useMutation({
    mutationFn: (entry: { english: string; notes: string }) =>
      send("save", { entries: [{ id: crypto.randomUUID(), context: "", ...entry }] }),
    onSuccess: () => client.invalidateQueries({ queryKey: expressionsQuery.queryKey }),
  });
  const kept = keep.isSuccess && (keep.variables.english === phrase || keep.variables.notes === phrase);
  const [selected, select] = useState<string>();
  const word = selected && data?.words.find(w => w.id === selected);
  const [statusFilter, setStatus] = useState("すべて");
  const [group, filter] = useState("すべての習熟度");
  const [limit, extend] = useState(50);
  const [sort, order] = useState("標準");
  const recoverable = restore.trim() ? data?.words.filter(w => hidden(w) &&
    normalize(w.word) === normalize(restore.trim())) : [];
  const siblings = word && counts.members.get(counts.keys.get(word.id) ?? "");
  if (word) return <Entry key={word.id} word={word} access={access} progress={progress} back={() => smoothly(() => select(undefined))}>
    {siblings && siblings.length > 1 && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-subtle">表記別の履歴</span>
      <ToggleGroup type="single" aria-label="表記" value={word.id} className="justify-start gap-1.5"
        onValueChange={id => { if (id) smoothly(() => select(id)); }}>
        {siblings.map(item => <ToggleGroupItem key={item.id} value={item.id}>{item.word}</ToggleGroupItem>)}
      </ToggleGroup>
    </div>}
    <Button disabled={update.isPending} size="sm"
      onClick={() => update.mutate({ id: word.id, choice: "exclude" })}>{siblings && siblings.length > 1 ? "この表記を非表示にする" : "非表示にする"}</Button>
    {update.isError && <span role="alert">保存できませんでした</span>}
  </Entry>;
  function showStatus(value: string) {
    if (!value) return;
    setStatus(value);
    extend(50);
  }
  const { hits, sentence, profile, extra, count } = searchWords({
    data, counts, expressions, progress, query, terms: terms.data?.hits, group, statusFilter, sort,
  });
  function status(w?: Word) {
    if (!w) return null;
    const s = progress?.map.get(w.id);
    const term = expressions.get(key(w));
    return (
      <Button
        aria-label={w.word + "の詳細"}
        variant="row"
        size="none"
        className="min-h-12 gap-3 px-2 text-right text-xs text-subtle"
        onClick={() => smoothly(() => select(w.id))}
      >
        <span>
          <span className="text-leaf">{counts.states.get(w.id)}</span>
            {(counts.members.get(counts.keys.get(w.id) ?? "")?.length ?? 0) > 1 && <small className="block">別表記</small>}
          {term && <span className="block">表現 {term.count}件</span>}
          {s && (
            <span className="block text-leaf tabular-nums">
              {sort === "時間が長い順"
                ? seconds(s.latency)
                : sort === "ミスが多い順"
                  ? s.lapses + "回"
                  : s.recent - s.misses + " / " + s.recent}
            </span>
          )}
        </span>
        <CaretRightIcon size={16} />
      </Button>
    );
  }
  const active = [statusFilter, group, sort].filter(
    (value) => value !== "すべて" && value !== "すべての習熟度" && value !== "標準",
  );
  const notes = history.data ?? [];
  const pick = [showStatus, filter, order];
  return (
    <div className="flex h-full flex-col gap-3">
      {external === undefined && <div className="relative">
        <MagnifyingGlassIcon aria-hidden className="pointer-events-none absolute top-4 left-4 text-subtle" />
        <Input
          type="search"
          id="wordSearch"
          autoFocus={matchMedia("(pointer: fine)").matches}
          autoComplete="off"
          className={"rounded-full pl-11" + (browse ? " pr-12" : "")}
          aria-label="単語を検索"
          placeholder="日本語・読み・英語・文"
          maxLength={1000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            extend(50);
          }}
        />
        {browse && (
          <Button
            aria-label="辞書の履歴と一覧"
            variant="ghost"
            size="icon"
            className="absolute top-0.5 right-1 size-10"
            onClick={() => browse("dictionary")}
          >
            <ClockCounterClockwiseIcon size={18} />
          </Button>
        )}
      </div>}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 px-1 text-xs text-subtle">
        {([["語彙", counts.estimate], ["聞き取り", counts.heard]] satisfies [string, number][]).map(([name, n]) => (
          <span key={name} className="flex items-baseline gap-2">
            <strong className={"font-card font-normal leading-none text-oak tabular-nums " + (external === undefined ? "text-3xl" : "text-5xl sm:text-6xl")}>
              <RollingNumber value={ready ? n : undefined} reserve="0,000" failed={!ready && !waiting} />
            </strong>
            {name}
          </span>
        ))}
        <span id="matches" className="ml-auto min-w-13 self-center text-right tabular-nums">
          {error ? "取得失敗" : (
            <Placeholder text="0,000件" pending={waiting || (terms.isFetching && !hits.length)}>{count.toLocaleString()}件</Placeholder>
          )}
        </span>
        {external !== undefined && browse && (
          <Button
            aria-label="辞書の履歴と一覧"
            variant="ghost"
            size="icon"
            className="size-9 self-center"
            onClick={() => browse("dictionary")}
          >
            <ClockCounterClockwiseIcon size={18} />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" disabled={!progress} className={"self-center " + (active.length ? "text-oak" : "")}>
              <SlidersHorizontalIcon size={16} />
              {active.join(" · ") || "絞り込み"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="p-2">
            <div className="flex gap-2">
              {Object.entries(filters).map(([name, options], i) => (
                <DropdownMenuRadioGroup
                  key={name}
                  value={[statusFilter, group, sort][i]}
                  onValueChange={(value) => {
                    smoothly(() => {
                      pick[i]?.(value);
                      extend(50);
                    });
                  }}
                >
                  <DropdownMenuLabel>{name}</DropdownMenuLabel>
                  {options.map((option) => (
                    <DropdownMenuRadioItem key={option} value={option} onSelect={(event) => event.preventDefault()}>
                      {option === "すべての習熟度" ? "すべて" : option}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              ))}
            </div>
            {active.length > 0 && (
              <DropdownMenuItem
                className="mt-1 justify-center text-subtle"
                onSelect={() => smoothly(() => {
                  setStatus("すべて");
                  filter("すべての習熟度");
                  order("標準");
                  extend(50);
                })}
              >
                リセット
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {lastHidden && <div className="flex items-center justify-between text-sm" role="status">
        「{lastHidden.word}」を非表示にしました
        <Button size="sm" disabled={update.isPending}
          onClick={() => update.mutate({ id: lastHidden.id, choice: lastHidden.choice ?? null })}>元に戻す</Button>
      </div>}
      {update.isError && <span role="alert">保存できませんでした</span>}
      {variants.error && <Button variant="link" size="sm" className="self-start px-0 text-danger" onClick={() => void variants.refetch()}>表記を再取得</Button>}
      {stats.error && (
        <Button variant="link" size="sm" className="self-start px-0 text-danger" onClick={() => void stats.refetch()}>
          学習記録を再取得
        </Button>
      )}
      {terms.error && (
        <Button size="sm" className="self-start" onClick={() => void terms.refetch()}>
          辞書を再検索
        </Button>
      )}
      <div
        id="results"
        key={input + statusFilter}
        className="-mx-1 min-h-40 flex-1 [#words_&]:h-[min(44dvh,380px)] [#words_&]:flex-none overflow-auto overscroll-contain px-1"
      >
        {phrase && (
          <div role="status" className="flex items-start gap-3 px-1 pb-3">
            {translation.data ? (
              <>
                <p lang={translation.data.target} className="ui-enter min-w-0 flex-1 font-card text-lg leading-relaxed wrap-anywhere whitespace-pre-wrap">
                  {translation.data.output}
                </p>
                <Button
                  size="sm"
                  disabled={keep.isPending || kept}
                  className={kept ? "text-oak" : ""}
                  onClick={() => {
                    const { output, target } = translation.data;
                    keep.mutate(target === "ja" ? { english: phrase, notes: output } : { english: output, notes: phrase });
                  }}
                >
                  <BookmarkSimpleIcon size={16} weight={kept ? "fill" : "regular"} />
                  {kept ? "保存済み" : keep.isError ? "再試行" : "表現に保存"}
                </Button>
              </>
            ) : translation.error ? (
              <p className="flex-1 text-sm text-subtle">
                {translation.error.message}
                <Button variant="link" size="sm" onClick={() => void translation.refetch()}>再試行</Button>
              </p>
            ) : (
              <p className="flex-1 text-sm text-subtle">翻訳中…</p>
            )}
          </div>
        )}
        {browse && !input && !active.length && (
          <section aria-label="言えなかった表現" className="mb-3">
            <div className="flex items-center justify-between">
              <h2 className="px-1 text-xs text-subtle">言えなかった表現</h2>
              <Button variant="ghost" size="sm" onClick={() => browse("expressions")}>
                <Placeholder text="すべて 0" pending={history.isPending}>{notes.length ? "すべて " + notes.length : "追加"}</Placeholder>
                <CaretRightIcon size={14} />
              </Button>
            </div>
            <Crossfade pending={history.isPending} loading={<NotesLoading />}>
            <ul className="divide-y divide-ink/10">
              {notes.slice(0, 3).map((entry) => (
                <li key={entry.id}>
                  <Button variant="row" size="none" className="min-h-12 w-full gap-3 px-1 py-2" onClick={() => browse("expressions")}>
                    <span lang="en" className="min-w-0 flex-1 truncate">{entry.english}</span>
                    <span className="shrink-0 text-xs text-subtle">{day.format(entry.created)}</span>
                  </Button>
                </li>
              ))}
            </ul>
            </Crossfade>
            <h2 className="mt-4 px-1 text-xs text-subtle">単語</h2>
          </section>
        )}
        {extra.length > 0 && (
          <ul aria-label="言えなかった表現の単語" className="divide-y divide-ink/10">
            {extra.slice(0,limit).map(term => (
              <li key={key(term)}>
                <Button variant="row" size="none" className="min-h-16 w-full px-1 py-2 wrap-anywhere"
                  onClick={event => access.lookup([term.word,term.reading],event.currentTarget)}>
                  <span className="flex-1">
                    <strong className="font-card text-lg">{term.word}</strong>
                    {term.word !== term.reading && <span className="ml-2 text-sm text-subtle">{term.reading}</span>}
                    <span className="block text-sm text-subtle" lang="en">{term.meaning}</span>
                  </span>
                  <span className="text-xs text-subtle">表現 {term.count}件</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {sentence && Results && (
          <div ref={searched}>
            <Results
              key={group + sort}
              query={input}
              source="vocabulary"
              hits={sentence.slice(0, limit)}
              record={record}
              extra={(hit) => status(profile(hit))}
              choose={(hit, source, rank) => {
                record([
                  { kind: "dictionaryOpen", word: hit.word, query: input, source, path: hit.path, rank },
                ]);
                openEntry(input, hit);
              }}
            />
            {save.isError && (
              <Button size="sm" onClick={() => save.variables && save.mutate(save.variables)}>
                履歴の保存を再試行
              </Button>
            )}
            <a
              className="mt-2 block py-1 text-[0.625rem] leading-4 text-subtle"
              href="/assets/heads/credits.txt"
              target="_blank"
              rel="noreferrer"
            >
              JMdict © EDRDG · CC BY-SA 4.0
            </a>
          </div>
        )}
        {data && !waiting && !count && !terms.isFetching && (
          <p className="py-12 text-center text-sm text-subtle">該当する単語はありません。</p>
        )}
        <Crossfade pending={waiting} loading={<WordsLoading />}>
        <ul key={group + sort} className="divide-y divide-ink/10">
          {Array.from({ length: Math.ceil(Math.min(hits.length, limit) / 50) }, (_, i) => (
            <WordRows key={i} words={hits.slice(i * 50, (i + 1) * 50)} access={access} status={status} />
          ))}
          {(hits.length > limit || extra.length > limit || (sentence?.length ?? 0) > limit) && (
            <li>
              <Button size="sm" className="my-2 w-full" onClick={() => extend((n) => n + 50)}>
                もっと見る
              </Button>
            </li>
          )}
        </ul>
        </Crossfade>
        <details className="mt-4 text-xs leading-relaxed text-subtle">
          <summary>非表示の語</summary>
          <div className="my-2 flex flex-wrap items-center gap-2">
            <Input aria-label="非表示の語を復元" placeholder="復元する語" value={restore}
              onChange={e => setRestore(e.target.value)} />
            {recoverable?.map(w => <Button key={w.id} disabled={update.isPending} size="sm"
              onClick={() => update.mutate({ id: w.id, choice: "include" })}>{w.word} {w.reading} を復元</Button>)}
          </div>
        </details>
      </div>
    </div>
  );
}

type Example = { id: string; sentence: string; source: string };

function WordRows({
  words,
  access,
  status,
}: {
  words: Word[];
  access: Access;
  status: (word: Word) => ReactNode;
}) {
  const ids = words.map((w) => w.id);
  const examples = useQuery({
    queryKey: ["learning", "examples", ids],
    queryFn: async () => {
      const rows = await post<Example[]>(api.examples, ids);
      return new Map(rows.map((row) => [row.id, row]));
    },
    staleTime: 300000,
  });
  return words.map((word) => {
    const example = examples.data?.get(word.id);
    return (
      <li key={word.id} className="flex items-center gap-1">
        <Button
          variant="row"
          size="none"
          className={wordRow}
          onClick={(event) => access.lookup(detail(word), event.currentTarget)}
        >
          <span className={wordTitle}>
            <span className="font-card text-xl font-semibold wrap-anywhere sm:text-2xl">{word.word}</span>
            {word.word !== word.reading && (
              <span className="text-sm text-subtle wrap-anywhere">{word.reading}</span>
            )}
          </span>
          <span className={wordExample}>
            <Placeholder text="もう一度お願いします。" pending={examples.isPending}>{example ? access.clean(example.sentence) : "\u00a0"}</Placeholder>
          </span>
          <span className={wordSource}>
            <Placeholder text="YouTube" pending={examples.isPending}>{example && sourceName(example.source)}</Placeholder>
          </span>
        </Button>
        {status(word)}
      </li>
    );
  });
}

function sourceName(source: string) {
  if (source.startsWith("youtube:")) return "YouTube";
  if (source === "mkv") return "動画ファイル";
  if (source === "deck" || source === "edit" || source === "card") return "カード";
  return source;
}
