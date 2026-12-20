import { api } from "../../contracts.ts";
import { type ReactNode, lazy, Suspense, useCallback, useDeferredValue, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input, Select, ToggleGroup, ToggleGroupItem } from "../../ui.tsx";
import { CaretRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { wordsQuery, label, normalize, type Word } from "./data.ts";
import { directory, expressionsQuery, key } from "./directory.ts";
import type { Hit } from "./lexicon.ts";
import { useRecorder } from "./activity.ts";
import { Entry } from "./explorer.tsx";
import { detail, pill, post, progressQuery, seconds, type Access } from "./learning.ts";

const Results = lazy(async () => ({ default: (await import("./dictionary-entry.tsx")).Results }));

export function Words({
  openEntry,
  ...access
}: Access & {
  openEntry: (text: string, hit: Hit) => void;
}) {
  const [text, setText] = useState("");
  const input = useDeferredValue(text).trim();
  const query = normalize(input);
  const { data, error } = useQuery(wordsQuery);
  const history = useQuery(expressionsQuery);
  const expressions = useMemo(
    () => directory(data?.bySpelling ?? new Map(), history.data ?? []).terms,
    [data, history.data],
  );
  const { record, save } = useRecorder(access.session, "vocabulary");
  const terms = useQuery({
    queryKey: ["jmdictSearch", input],
    enabled: !!data && query.length > 1 && query.length <= 100 && /[ぁ-ヿ\p{Script=Han}]/u.test(query),
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 350));
      signal.throwIfAborted();
      return (await import("./lexicon.ts")).search(input);
    },
  });
  const searched = useCallback(() => {
    record([{ kind: "dictionarySearch", source: "vocabulary", query: input }]);
  }, [input, record]);
  const stats = useQuery(progressQuery);
  const progress = stats.data;
  const [word, select] = useState<Word>();
  const [statusFilter, setStatus] = useState("すべて");
  const [group, filter] = useState("すべての習熟度");
  const [limit, extend] = useState(50);
  const [sort, order] = useState("標準");
  if (word) return <Entry word={word} access={access} progress={progress} back={() => select(undefined)} />;
  const matches = (word?: Word) =>
    (statusFilter === "すべて" || (word ? label(word.status) === statusFilter : statusFilter === "未習得")) &&
    (group === "すべての習熟度" || (word && progress?.category(word.id) === group));
  let statusMatch = false;
  let unknown = 0;
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields, status } of data?.index ?? []) {
    if (query && status.includes(query)) statusMatch = true;
    if (status === "未習得") unknown++;
    if (!matches(w)) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query) ||
      (expressions.size && normalize(expressions.get(key(w))?.meaning ?? "").includes(query))) groups[2].push(w);
  }
  const parts = !statusMatch && terms.data?.some((hit) => hit.surface) ? terms.data : undefined;
  const profile = ({ word }: Hit) =>
    data?.bySpelling.get(normalize(word.written) + "\n" + normalize(word.reading));
  const sentence = parts?.filter((hit) => matches(profile(hit)));
  const linked = sentence && new Set(sentence.map(profile));
  const hits = linked ? groups.flat().filter((w) => !linked.has(w)) : groups.flat();
  const extra = query && statusFilter === "すべて" && group === "すべての習熟度"
    ? [...expressions.values()].filter(term => !data?.bySpelling.has(key(term)) &&
        [term.word,term.reading,term.meaning].some(value => normalize(value).includes(query)))
    : [];
  const count = hits.length + (sentence?.length ?? 0) + extra.length;
  if (progress && sort !== "標準") {
    const score = (w?: Word) => {
      const r = w && progress.map.get(w.id);
      if (!r) return -1;
      return sort === "最近" ? r.last : sort === "時間が長い順" ? (r.latency ?? -1) : r.lapses;
    };
    hits.sort((a, b) => score(b) - score(a));
    sentence?.sort((a, b) => score(profile(b)) - score(profile(a)));
  }
  function status(w?: Word) {
    if (!w) return null;
    const s = progress?.map.get(w.id);
    const term = expressions.get(key(w));
    return (
      <button
        aria-label={w.word + "の詳細"}
        className="flex min-h-12 shrink-0 items-center gap-3 rounded-xl px-2 hover:bg-white/5 text-right text-xs text-neutral-400"
        onClick={() => select(w)}
      >
        <span>
          {s ? progress?.category(w.id) : label(w.status)}
          {term && <span className="block text-mint">表現 {term.count}件</span>}
          {s && (
            <span className="block text-emerald-200">
              {sort === "時間が長い順"
                ? seconds(s.latency)
                : sort === "ミスが多い順"
                  ? s.lapses + "回"
                  : s.recent - s.misses + " / " + s.recent}
            </span>
          )}
        </span>
        <CaretRightIcon size={16} />
      </button>
    );
  }
  return (
    <div className="flex h-full flex-col gap-3">
      {stats.error && (
        <button className="mt-3 text-sm text-red-200" onClick={() => void stats.refetch()}>
          学習記録を再取得
        </button>
      )}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
        <div className="relative flex-1">
          <MagnifyingGlassIcon
            aria-hidden
            className="pointer-events-none absolute top-4 left-4 text-subtle"
          />
          <Input
            type="search"
            id="search"
            className="pl-11 [#words_&]:bg-white/10"
            aria-label="単語を検索"
            placeholder="単語・文・読み・状態で検索"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              extend(50);
            }}
          />
        </div>
        <ToggleGroup
          type="single"
          aria-label="単語の状態"
          value={statusFilter}
          onValueChange={(value) => {
            if (value) {
              setStatus(value);
              extend(50);
            }
          }}
        >
          {["すべて", "未習得", "カード", "習得済み"].map((status) => (
            <ToggleGroupItem key={status} value={status} className="max-[360px]:text-xs">
              {status}
              {status === "未習得" && data && (
                <span className="text-xs tabular-nums max-[360px]:hidden">
                  {unknown.toLocaleString("ja-JP", { notation: "compact" })}
                </span>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Select
          label="習熟度"
          value={group}
          disabled={!progress}
          options={["すべての習熟度", "苦手", "要確認", "安定", "学習中", "未評価"]}
          onValueChange={(value) => {
            filter(value);
            extend(50);
          }}
        />
        <Select
          label="並べ替え"
          value={sort}
          disabled={!progress}
          options={["標準", "最近", "時間が長い順", "ミスが多い順"]}
          onValueChange={(value) => {
            order(value);
            extend(50);
          }}
        />
        <span id="matches" className="ml-auto text-xs text-neutral-400">
          {error
            ? "取得失敗"
            : !data || (terms.isFetching && !hits.length)
              ? "読み込み中…"
              : count.toLocaleString() + "件"}
        </span>
      </div>
      {terms.error && (
        <button className={pill} onClick={() => void terms.refetch()}>
          辞書を再検索
        </button>
      )}
      <div
        id="results"
        key={input + statusFilter}
        className="min-h-40 flex-1 [#words_&]:h-[min(44dvh,380px)] [#words_&]:flex-none overflow-auto overscroll-contain"
      >
        {extra.length > 0 && (
          <ul aria-label="言えなかった表現の単語" className="divide-y divide-white/10">
            {extra.slice(0,limit).map(term => (
              <li key={key(term)}>
                <button className="flex min-h-16 w-full items-center gap-2 py-2 text-left wrap-anywhere"
                  onClick={event => access.lookup([term.word,term.reading],event.currentTarget)}>
                  <span className="flex-1">
                    <strong>{term.word}</strong>
                    {term.word !== term.reading && <span className="ml-2 text-sm text-subtle">{term.reading}</span>}
                    <span className="block text-sm text-subtle" lang="en">{term.meaning}</span>
                  </span>
                  <span className="text-xs text-mint">表現 {term.count}件</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {sentence && (
          <div ref={searched}>
            <Suspense fallback={<p>読み込み中…</p>}>
              <Results
                key={group + sort}
                query={input}
                source="vocabulary"
                hits={sentence}
                record={record}
                extra={(hit) => status(profile(hit))}
                choose={(hit, source, rank) => {
                  record([
                    { kind: "dictionaryOpen", word: hit.word, query: input, source, path: hit.path, rank },
                  ]);
                  openEntry(input, hit);
                }}
              />
            </Suspense>
            {save.isError && (
              <button className={pill} onClick={() => save.variables && save.mutate(save.variables)}>
                履歴の保存を再試行
              </button>
            )}
            <a
              className="mt-2 block py-1 text-[0.625rem] leading-4 text-neutral-400"
              href="/assets/heads/credits.txt"
              target="_blank"
              rel="noreferrer"
            >
              JMdict © EDRDG · CC BY-SA 4.0
            </a>
          </div>
        )}
        {data && !count && !terms.isFetching && (
          <p className="py-12 text-center text-sm text-subtle">該当する単語はありません。</p>
        )}
        <ul key={group + sort} className="divide-y divide-white/10">
          {Array.from({ length: Math.ceil(Math.min(hits.length, limit) / 50) }, (_, i) => (
            <WordRows key={i} words={hits.slice(i * 50, (i + 1) * 50)} access={access} status={status} />
          ))}
          {(hits.length > limit || extra.length > limit) && (
            <li>
              <button className={pill} onClick={() => extend((n) => n + 50)}>
                もっと見る
              </button>
            </li>
          )}
        </ul>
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
        <button
          className="flex min-h-16 min-w-0 flex-1 flex-col justify-center gap-1 rounded-xl px-1 py-3 text-left hover:bg-white/5 sm:min-h-[76px] sm:flex-row sm:items-center sm:gap-5"
          onClick={(event) => access.lookup(detail(word), event.currentTarget)}
        >
          <span className="flex min-w-0 items-baseline gap-2 sm:w-1/4 sm:flex-col sm:gap-0">
            <span className="text-lg font-semibold wrap-anywhere sm:text-xl">{word.word}</span>
            {word.word !== word.reading && (
              <span className="text-sm text-subtle wrap-anywhere">{word.reading}</span>
            )}
          </span>
          <span className="min-w-0 truncate text-sm text-subtle sm:flex-1 sm:text-base sm:text-neutral-200">
            {example && access.clean(example.sentence)}
          </span>
          <span className="hidden w-28 truncate text-sm text-subtle md:block">
            {example && sourceName(example.source)}
          </span>
        </button>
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
