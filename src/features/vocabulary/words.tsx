import { api } from "../../contracts.ts";
import { type ReactNode, lazy, Suspense, useCallback, useDeferredValue, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Input, LoadingRows, Select, ToggleGroup, ToggleGroupItem } from "../../ui.tsx";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { coverage, variantKeys } from "./coverage.ts";
import { indexWords, variantsQuery, wordsQuery, hidden, noise, normalize, type Choice, type Word } from "./data.ts";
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
  const variants = useQuery(variantsQuery);
  const keys = useMemo(() => data && variants.data && variantKeys(data.words, variants.data), [data, variants.data]);
  const counts = useMemo(() => coverage(data?.words ?? [], progress, keys), [data, progress, keys]);
  const ready = !!(data && progress && keys);
  const [restore, setRestore] = useState("");
  const [lastHidden, remember] = useState<Word>();
  const client = useQueryClient();
  const update = useMutation({
    mutationFn: (change: { id: string; choice: Choice }) => post(api.wordChoice, change),
    onSuccess: (_, change) => {
      remember(change.choice === "exclude" ? data?.words.find(w => w.id === change.id) : undefined);
      select(undefined);
      client.setQueryData(wordsQuery.queryKey, previous => previous && indexWords(
        previous.words.map(item => item.id === change.id ? { ...item, choice: change.choice } : item),
      ));
    },
  });
  const [selected, select] = useState<string>();
  const word = selected && data?.words.find(w => w.id === selected);
  const [statusFilter, setStatus] = useState("すべて");
  const [group, filter] = useState("すべての習熟度");
  const [limit, extend] = useState(50);
  const [sort, order] = useState("標準");
  const recoverable = restore.trim() ? data?.words.filter(w => hidden(w) &&
    normalize(w.word) === normalize(restore.trim())) : [];
  const siblings = word && counts.members.get(counts.keys.get(word.id) ?? "");
  if (word) return <Entry key={word.id} word={word} access={access} progress={progress} back={() => select(undefined)}>
    {siblings && siblings.length > 1 && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-subtle">表記別の履歴</span>
      {siblings.map(item => <button key={item.id} className={pill} aria-pressed={item.id === word.id}
        disabled={item.id === word.id} onClick={() => select(item.id)}>{item.word}</button>)}
    </div>}
    <button disabled={update.isPending} className={pill}
      onClick={() => update.mutate({ id: word.id, choice: "exclude" })}>{siblings && siblings.length > 1 ? "この表記を非表示にする" : "非表示にする"}</button>
    {update.isError && <span role="alert">保存できませんでした</span>}
  </Entry>;
  function matches(w?: Word) {
    if (group !== "すべての習熟度" && (!w || progress?.category(w.id) !== group)) return false;
    if (!w) return statusFilter === "すべて" || statusFilter === "未習得";
    const state = counts.states.get(w.id);
    if (!state) return false;
    if (statusFilter === "推定語彙") return state === "習得済み";
    if (statusFilter === "聞き取り") return counts.listening.has(w.id);
    return statusFilter === "すべて" || state === statusFilter;
  }
  function showStatus(value: string) {
    if (!value) return;
    setStatus(value);
    extend(50);
  }
  let statusMatch = false;
  const unknown = new Set<string>();
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields } of data?.index ?? []) {
    const status = counts.states.get(w.id) ?? "";
    if (query && status.includes(query)) statusMatch = true;
    if (status === "未習得") unknown.add(counts.keys.get(w.id) ?? w.id);
    if (!matches(w)) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query) ||
      (expressions.size && normalize(expressions.get(key(w))?.meaning ?? "").includes(query))) groups[2].push(w);
  }
  const parts = !statusMatch && terms.data?.some((hit) => hit.surface) ? terms.data : undefined;
  const profile = ({ word }: Hit) =>
    data?.bySpelling.get(normalize(word.written) + "\n" + normalize(word.reading));
  const sentence = parts?.filter(hit => {
    const w = profile(hit);
    return w ? matches(w) : !noise(hit.word.written) && !data?.suppressed.has(normalize(hit.word.written)) && matches();
  });
  const linked = sentence && new Set(sentence.map(profile));
  const seen = new Set<string>();
  for (const item of linked ?? []) if (item) seen.add(counts.keys.get(item.id) ?? item.id);
  const hits = groups.flat().filter(w => {
    if (linked?.has(w)) return false;
    const key = counts.keys.get(w.id) ?? w.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
        onClick={() => select(w.id)}
      >
        <span>
          {counts.states.get(w.id)}
            {(counts.members.get(counts.keys.get(w.id) ?? "")?.length ?? 0) > 1 && <small className="block text-mint">別表記</small>}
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
      <div className="grid grid-cols-2 gap-1.5">
        {([["推定語彙", counts.estimate], ["聞き取り", counts.heard]] satisfies [string, number][]).map(([name, n]) => (
          <button key={name} disabled={!ready} aria-pressed={statusFilter === name}
            className="rounded-xl bg-white/5 py-2 text-xs text-subtle hover:bg-white/10 aria-pressed:bg-selected aria-pressed:text-mint"
            onClick={() => {
              setText("");
              filter("すべての習熟度");
              showStatus(statusFilter === name ? "すべて" : name);
            }}>
            {name}
            <strong className="mt-0.5 block text-xl font-medium text-white tabular-nums">
              {ready ? n.toLocaleString("ja-JP") : "—"}
            </strong>
          </button>
        ))}
      </div>
      <details className="text-xs leading-relaxed text-subtle">
        <summary className="cursor-pointer">集計方法と単語の整理</summary>
        <p>推定語彙は、直近5回に「もう一度」「難しい」がない習得済みの語（未評価を含む）、安定した語、聞き取れた語を表記と読みでまとめた数です。</p>
        <p>同じ読みで辞書の同じ項目に特定できる表記は、どちらの集計でも1語にまとめます。{ready && "推定語彙から重複 " + counts.overlaps + " 件を除外しました。"}元の表記は検索できます。</p>
        <p>聞き取りは音声から始めて、ヒント・再生の繰り返し・単語の参照なしで「正解」か「簡単」が別の日に2日以上続いた語です。</p>
        <p>非表示の語や明らかな音・記号は除きます。辞書にない俗語も含みます。非表示にしてもカードと学習履歴は残ります。</p>
        <div className="my-2 flex flex-wrap items-center gap-2">
          <Input aria-label="非表示の語を復元" placeholder="非表示の語を入力して復元" value={restore}
            onChange={e => setRestore(e.target.value)} />
          {recoverable?.map(w => <button key={w.id} disabled={update.isPending} className={pill}
            onClick={() => update.mutate({ id: w.id, choice: "include" })}>{w.word} {w.reading} を復元</button>)}
        </div>
      </details>
      {lastHidden && <div className="flex items-center justify-between text-sm" role="status">
        「{lastHidden.word}」を非表示にしました
        <button className={pill} disabled={update.isPending}
          onClick={() => update.mutate({ id: lastHidden.id, choice: lastHidden.choice ?? null })}>元に戻す</button>
      </div>}
      {update.isError && <span role="alert">保存できませんでした</span>}
      {variants.error && <button className="text-sm text-red-200" onClick={() => void variants.refetch()}>表記を再取得</button>}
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
          onValueChange={showStatus}
        >
          {["すべて", "未習得", "学習中", "習得済み"].map((status) => (
            <ToggleGroupItem key={status} value={status} className="max-[360px]:text-xs">
              {status}
              {status === "未習得" && data && (
                <span className="text-xs tabular-nums max-[360px]:hidden">
                  {unknown.size.toLocaleString("ja-JP", { notation: "compact" })}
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
        {!data && !error && <LoadingRows />}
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
            <Suspense fallback={<LoadingRows />}>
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
