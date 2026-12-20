import { type ComponentType, lazy, Suspense, useCallback, useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretRightIcon } from "@phosphor-icons/react";
import { wordsQuery, label, normalize, type Word } from "./data.ts";
import type { Hit } from "./lexicon.ts";
import { useRecorder } from "./activity.ts";
import { Entry } from "./explorer.tsx";
import { detail, pill, progressQuery, seconds, type Access } from "./learning.ts";

const Results = lazy(async () => ({ default: (await import("./dictionary-entry.tsx")).Results }));

export type SelectControl = ComponentType<{
  label: string;
  value: string;
  disabled: boolean;
  options: readonly string[];
  onValueChange: (value: string) => void;
}>;

export function Words({
  Select,
  openEntry,
  ...access
}: Access & {
  Select: SelectControl;
  openEntry: (text: string, hit: Hit) => void;
}) {
  const [text, setText] = useState("");
  const input = useDeferredValue(text).trim();
  const query = normalize(input);
  const { data, error } = useQuery(wordsQuery);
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
  const [group, filter] = useState("すべて");
  const [limit, extend] = useState(50);
  const [sort, order] = useState("標準");
  if (word) return <Entry word={word} access={access} progress={progress} back={() => select(undefined)} />;
  let statusMatch = false;
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields, status } of data?.index ?? []) {
    if (query && status.includes(query)) statusMatch = true;
    if (group !== "すべて" && progress?.category(w.id) !== group) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query)) groups[2].push(w);
  }
  const parts = !statusMatch && terms.data?.some((hit) => hit.surface) ? terms.data : undefined;
  const profile = ({ word }: Hit) =>
    data?.bySpelling.get(normalize(word.written) + "\n" + normalize(word.reading));
  const sentence = parts?.filter((hit) => {
    const saved = profile(hit);
    return group === "すべて" || (saved && progress?.category(saved.id) === group);
  });
  const linked = sentence && new Set(sentence.map(profile));
  const hits = linked ? groups.flat().filter((w) => !linked.has(w)) : groups.flat();
  const count = hits.length + (sentence?.length ?? 0);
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
    return (
      <button
        aria-label={w.word + "の詳細"}
        className="flex min-h-12 shrink-0 items-center gap-1 px-1 text-right text-xs text-neutral-400"
        onClick={() => select(w)}
      >
        <span>
          {s ? progress?.category(w.id) : label(w.status)}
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
    <>
      {stats.error && (
        <button className="mt-3 text-sm text-red-200" onClick={() => void stats.refetch()}>
          学習記録を再取得
        </button>
      )}
      <input
        autoFocus
        type="search"
        id="search"
        className="my-3 w-full rounded-xl bg-white/10 p-3 text-lg"
        aria-label="単語を検索"
        placeholder="単語・文・読み・状態で検索"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          extend(50);
        }}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Select
          label="習熟度"
          value={group}
          disabled={!progress}
          options={["すべて", "苦手", "要確認", "安定", "学習中", "未評価"]}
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
      <div id="results" key={input} className="mt-2 h-[min(44dvh,380px)] overflow-auto overscroll-contain">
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
        <ul key={group + sort} className="divide-y divide-white/10">
          {hits.slice(0, limit).map((w) => (
            <li key={w.id} className="flex items-center gap-1">
              <button
                className="flex min-h-14 min-w-0 flex-1 flex-wrap items-center gap-x-2 rounded-xl px-1 py-2 text-left hover:bg-white/5"
                onClick={(e) => access.lookup(detail(w), e.currentTarget)}
              >
                <span className="wrap-anywhere">{w.word}</span>
                <span className="text-sm text-neutral-400">{w.word !== w.reading && w.reading}</span>
              </button>
              {status(w)}
            </li>
          ))}
          {hits.length > limit && (
            <li>
              <button className={pill} onClick={() => extend((n) => n + 50)}>
                もっと見る
              </button>
            </li>
          )}
        </ul>
      </div>
    </>
  );
}
