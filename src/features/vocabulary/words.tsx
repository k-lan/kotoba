import { useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretRightIcon } from "@phosphor-icons/react";
import { wordsQuery, label, normalize, type Word } from "./data.ts";
import { Entry, Habits, Practice } from "./explorer.tsx";
import { Reader } from "./reader.tsx";
import { detail, pill, progressQuery, seconds, type Access } from "./learning.ts";

export function Words(access: Access) {
  const [text, setText] = useState("");
  const query = normalize(useDeferredValue(text).trim());
  const { data, error } = useQuery(wordsQuery);
  const stats = useQuery(progressQuery);
  const progress = stats.data;
  const [word, select] = useState<Word>();
  const [tab, open] = useState("一覧");
  const [group, filter] = useState("すべて");
  const [limit, extend] = useState(50);
  const [sort, order] = useState("標準");
  if (word) return <Entry word={word} access={access} progress={progress} back={() => select(undefined)} />;
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields, status } of data?.index ?? []) {
    if (group !== "すべて" && progress?.category(w.id) !== group) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query)) groups[2].push(w);
  }
  const hits = groups.flat();
  if (progress && sort !== "標準") {
    const score = (w: Word) => {
      const r = progress.map.get(w.id);
      if (!r) return -1;
      return sort === "最近" ? r.last : sort === "時間" ? (r.latency ?? -1) : r.lapses;
    };
    hits.sort((a, b) => score(b) - score(a));
  }
  return (
    <>
      <nav className="flex gap-1 overflow-x-auto">
        {["一覧", "聞き取り", "字幕", "傾向"].map((t) => (
          <button
            key={t}
            className={pill}
            aria-pressed={tab === t}
            onClick={() => {
              access.stop();
              open(t);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {stats.error && (
        <button className="mt-3 text-sm text-red-200" onClick={() => void stats.refetch()}>
          学習記録を再取得
        </button>
      )}
      {tab === "一覧" ? (
        <>
          <input
            autoFocus
            type="search"
            id="search"
            className="my-3 w-full rounded-xl bg-white/10 p-3 text-lg"
            aria-label="単語を検索"
            placeholder="単語・読み・状態で検索"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              extend(50);
            }}
          />
          <div className="flex items-center gap-2 text-sm">
            <select
              aria-label="習熟度"
              className="rounded-xl bg-neutral-800 p-2"
              value={group}
              disabled={!progress}
              onChange={(e) => {
                filter(e.target.value);
                extend(50);
              }}
            >
              {["すべて", "苦手", "要確認", "安定", "学習中", "未評価"].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select
              aria-label="並べ替え"
              className="rounded-xl bg-neutral-800 p-2"
              value={sort}
              disabled={!progress}
              onChange={(e) => order(e.target.value)}
            >
              {["標準", "最近", "時間", "ミス"].map((s) => (
                <option key={s} value={s}>
                  {s === "時間" ? "時間が長い順" : s === "ミス" ? "ミスが多い順" : s}
                </option>
              ))}
            </select>
            <span id="matches" className="ml-auto text-xs text-neutral-400">
              {error ? "取得失敗" : !data ? "読み込み中…" : hits.length.toLocaleString() + "件"}
            </span>
          </div>
          <ul
            key={query + group + sort}
            id="results"
            className="mt-2 h-[min(44dvh,380px)] divide-y divide-white/10 overflow-auto overscroll-contain"
          >
            {hits.slice(0, limit).map((w) => {
              const s = progress?.map.get(w.id);
              return (
                <li key={w.id} className="flex items-center gap-1">
                  <button
                    className="flex min-h-14 min-w-0 flex-1 flex-wrap items-center gap-x-2 rounded-xl px-1 py-2 text-left hover:bg-white/5"
                    onClick={(e) => access.lookup(detail(w), e.currentTarget)}
                  >
                    <span className="wrap-anywhere">{w.word}</span>
                    <span className="text-sm text-neutral-400">{w.word !== w.reading && w.reading}</span>
                  </button>
                  <button
                    aria-label={w.word + "の詳細"}
                    className="flex min-h-12 shrink-0 items-center gap-1 px-1 text-right text-xs text-neutral-400"
                    onClick={() => select(w)}
                  >
                    <span>
                      {s ? progress?.category(w.id) : label(w.status)}
                      {s && (
                        <span className="block text-emerald-200">
                          {sort === "時間"
                            ? seconds(s.latency)
                            : sort === "ミス"
                              ? s.lapses + "回"
                              : s.recent - s.misses + " / " + s.recent}
                        </span>
                      )}
                    </span>
                    <CaretRightIcon size={16} />
                  </button>
                </li>
              );
            })}
            {hits.length > limit && (
              <li>
                <button className={pill} onClick={() => extend((n) => n + 50)}>
                  もっと見る
                </button>
              </li>
            )}
          </ul>
        </>
      ) : !progress || !data ? (
        <p className="my-4">{error || stats.error ? "記録を取得できませんでした" : "読み込み中…"}</p>
      ) : tab === "傾向" ? (
        <Habits progress={progress} />
      ) : tab === "字幕" ? (
        <Reader access={access} progress={progress} words={data.words} />
      ) : (
        <Practice access={access} progress={progress} words={data.words} />
      )}
    </>
  );
}
