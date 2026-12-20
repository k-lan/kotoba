import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../contracts.ts";
import { pill } from "./learning.ts";

async function translate(text: string, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 400);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  const response = await fetch(api.translate, {
    method: "POST", signal, body: JSON.stringify({ text }),
  });
  if (response.status === 401) location.replace("/");
  if (response.status === 503) throw new Error("この環境では翻訳を利用できません。");
  if (!response.ok) throw new Error("翻訳できませんでした。");
  const result: { output: string; target: "ja" | "en" } = await response.json();
  return result;
}

export default function Translator() {
  const [input, setInput] = useState("");
  const [composing, compose] = useState(false);
  const text = composing ? "" : input.trim();
  const result = useQuery({
    queryKey: ["translation", text],
    enabled: !!text,
    queryFn: ({ signal }) => translate(text, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 60000,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm text-subtle">日本語 ⇄ 英語 · 自動判定</h2>
      <div className="rounded-2xl bg-white/7 p-4">
        <textarea aria-label="原文" maxLength={1000} rows={4} value={input}
          className="w-full resize-y bg-transparent text-lg leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-mint"
          placeholder="日本語か英語を入力または貼り付け"
          onCompositionStart={() => compose(true)}
          onCompositionEnd={e => { setInput(e.currentTarget.value); compose(false); }}
          onChange={e => setInput(e.target.value)} />
        <div className="flex items-center justify-between gap-2 text-xs text-subtle">
          <span>入力後に Cloudflare AI で自動翻訳 · {input.length}/1000</span>
          <button className={pill} disabled={!input} onClick={() => setInput("")}>消去</button>
        </div>
      </div>
      <div role="status" className="space-y-3 px-1 wrap-anywhere">
        {text && result.isPending && <p className="text-subtle">翻訳中…</p>}
        {text && result.error && <p>{result.error.message} <button className={pill} onClick={() => void result.refetch()}>再試行</button></p>}
        {text && result.data && (
          <>
            <p lang={result.data.target} className="text-xl leading-relaxed whitespace-pre-wrap">{result.data.output}</p>
            <Copy key={result.data.output} value={result.data.output} />
          </>
        )}
      </div>
    </div>
  );
}

function Copy({ value }: { value: string }) {
  const [label, change] = useState("コピー");
  return <button className={pill} onClick={async () => {
    try {
      await navigator.clipboard.writeText(value);
      change("コピーしました");
    } catch {
      change("選択してコピーしてください");
    }
  }}>{label}</button>;
}
