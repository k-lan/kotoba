import { useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { wordsQuery, label, normalize, type Word } from "./data.ts";

export function Words({ lookup }: { lookup: (detail: readonly string[], anchor: HTMLElement) => void }) {
  const [text, setText] = useState("");
  const query = normalize(useDeferredValue(text).trim());
  const { data, error } = useQuery(wordsQuery);
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  if (data && query)
    for (const { word, fields, status } of data.index) {
      if (fields.includes(query)) groups[0].push(word);
      else if (fields.some((field) => field.startsWith(query))) groups[1].push(word);
      else if (fields.some((field) => field.includes(query)) || status.includes(query)) groups[2].push(word);
    }
  const hits = query ? groups.flat() : (data?.words ?? []);
  return (
    <>
      <input
        autoFocus
        className="my-3 w-full rounded-xl bg-white/10 p-3 text-lg"
        type="search"
        id="search"
        lang="ja"
        aria-label="単語を検索"
        placeholder="単語・読み・状態で検索"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <p id="matches" className="my-2 text-sm text-neutral-400">
        {error
          ? "単語帳を読み込めませんでした。"
          : !data
            ? "読み込み中…"
            : hits.length.toLocaleString() + "件" + (hits.length > 50 ? " · 先頭50件を表示" : "")}
      </p>
      <ul
        key={query}
        id="results"
        className="h-[min(48dvh,380px)] divide-y divide-white/10 overflow-auto overscroll-contain"
      >
        {hits.slice(0, 50).map((word, i) => (
          <li key={i}>
            <button
              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5"
              onClick={(event) =>
                lookup(word.detail ? JSON.parse(word.detail) : [word.word, word.reading], event.currentTarget)
              }
            >
              {word.word}
              <span className="text-sm text-neutral-400">
                {word.reading === word.word ? "" : word.reading}
              </span>
              <small className="ml-auto text-xs text-neutral-400">{label(word.status)}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
