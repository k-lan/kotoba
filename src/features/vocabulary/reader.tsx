import { watch } from "./playback.ts";
import { useMemo, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { batches, recommendations, srt, timeline, type Line } from "./cues.ts";
import { detail, pill, post, record, type Progress, type Access } from "./learning.ts";
import type { Word } from "./data.ts";

type Source = { title: string | null; source: string; total: number };
type Stored = Omit<Line, "tokens" | "patterns" | "source"> & { tokens: string; patterns: string | null };
type Props = { words: Word[]; progress: Progress; access: Access };

function Transcript({ lines, words, progress, access }: { lines: Line[] } & Props) {
  const [tab, setTab] = useState("おすすめ");
  const [query, filter] = useState("");
  const [visible, extend] = useState(40);
  const [seen] = useState(() => new Set<string>());
  const [error, report] = useState("");
  const player = useRef<HTMLVideoElement | null>(null);
  const [file, attach] = useState<File>();
  const bind = useMemo(
    () => (node: HTMLVideoElement | null) => {
      if (!file || !node) return;
      player.current = node;
      const url = URL.createObjectURL(file);
      node.src = url;
      const monitor = watch(node, lines, (kind, values) => {
        void record(access.session, kind, values).catch(() => report("再生記録を保存できませんでした"));
      });
      for (const line of lines) {
        if (line.endMs > line.startMs && line.startMs >= 0)
          monitor.track.addCue(new VTTCue(line.startMs / 1000, line.endMs / 1000, line.sentence));
      }
      monitor.track.mode = "showing";
      return () => {
        monitor.stop();
        node.pause();
        player.current = null;
        URL.revokeObjectURL(url);
      };
    },
    [file, lines, access.session],
  );
  const byTerm = useMemo(() => new Map(words.map((w) => [w.word + "\t" + w.reading, w])), [words]);
  const ranked = useMemo(() => recommendations(lines, words, progress), [lines, words, progress]);
  const hits = ranked.filter(
    ({ line, score }) =>
      (tab === "おすすめ" ? score > 0 : tab === "文型" ? line.patterns.length : true) &&
      line.sentence.includes(query.trim()),
  );
  if (tab === "おすすめ") hits.sort((a, b) => b.score - a.score);
  const observe = useMemo(
    () => (line: Line) => (node: HTMLElement | null) => {
      if (!node || seen.has(line.id)) return;
      let timer: number | undefined;
      let visible = false;
      function schedule() {
        window.clearTimeout(timer);
        if (!visible || document.hidden || seen.has(line.id)) return;
        timer = window.setTimeout(() => {
          if (document.hidden || seen.has(line.id)) return;
          seen.add(line.id);
          void record(access.session, "exposure", {
            context: line.id,
            mode: "reading",
            surface: "transcript",
            visibleMs: 1800,
          }).catch(() => {
            seen.delete(line.id);
            report("閲覧記録を保存できませんでした");
          });
        }, 1800);
      }
      const observer = new IntersectionObserver(
        (entries) => {
          visible = (entries[0]?.intersectionRatio ?? 0) >= 0.8;
          schedule();
        },
        { threshold: 0.8 },
      );
      observer.observe(node);
      document.addEventListener("visibilitychange", schedule);
      return () => {
        observer.disconnect();
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", schedule);
      };
    },
    [access.session, seen],
  );
  return (
    <>
      {!file ? (
        <label className={pill + " ml-2 inline-block cursor-pointer"}>
          動画を開く
          <input
            className="sr-only"
            type="file"
            accept="video/*,audio/*"
            onChange={(e) => attach(e.target.files?.[0])}
          />
        </label>
      ) : (
        <>
          <button
            className={pill + " ml-2"}
            onClick={() => {
              attach(undefined);
              report("");
            }}
          >
            動画を閉じる
          </button>
          <video
            ref={bind}
            playsInline
            controls
            className="mt-2 max-h-[24dvh] w-full rounded-xl bg-black"
            onError={() => report("このファイルを再生できません")}
          />
        </>
      )}
      <input
        className="my-3 w-full rounded-xl bg-white/10 p-3"
        type="search"
        placeholder="字幕を検索"
        value={query}
        onChange={(e) => {
          filter(e.target.value);
          extend(40);
        }}
      />
      <div className="flex items-center gap-1">
        {["おすすめ", "文型", "すべて"].map((t) => (
          <button
            className={pill}
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t);
              extend(40);
            }}
          >
            {t}
          </button>
        ))}
        <small className="ml-auto">{hits.length}件</small>
      </div>
      <p role="status" className="text-xs text-red-300">
        {error}
      </p>
      <div
        key={tab + query}
        className={
          "mt-2 divide-y divide-white/10 overflow-y-auto overscroll-contain " +
          (file ? "max-h-[22dvh]" : "max-h-[44dvh]")
        }
      >
        {hits.slice(0, visible).map(({ line, target, repeats }) => (
          <div className="py-3" key={line.id} ref={observe(line)}>
            <p className="mb-1 text-xs text-neutral-400">
              <button
                disabled={!file || line.startMs == null}
                className="enabled:rounded-full enabled:bg-white/10 enabled:px-3 enabled:py-2 enabled:text-emerald-200"
                onClick={() => {
                  const video = player.current;
                  if (!video) return;
                  video.currentTime = line.startMs / 1000;
                  void video.play().catch(() => report("再生できませんでした"));
                }}
              >
                {Math.floor(line.startMs / 60000)}:
                {String(Math.floor(line.startMs / 1000) % 60).padStart(2, "0")}
              </button>
              　{line.speaker}{" "}
              {tab === "おすすめ" && (
                <span className="text-emerald-200">
                  {target} · {repeats}回
                </span>
              )}
              　{line.patterns.join("・")}
            </p>
            <p className="font-serif text-lg leading-relaxed wrap-anywhere">
              {line.tokens.length
                ? line.tokens.map((t, i) => {
                    if (typeof t === "string") return t;
                    const word = byTerm.get((t[5] || t[0]) + "\t" + (t[1] ?? ""));
                    return (
                      <button
                        className="rounded hover:bg-white/10 data-[target=true]:text-emerald-200"
                        key={i}
                        data-target={tab === "おすすめ" && (t[5] || t[0]) === target}
                        onClick={(e) => {
                          player.current?.pause();
                          access.lookup(word ? detail(word) : t, e.currentTarget, line.id);
                        }}
                      >
                        {t[0]}
                      </button>
                    );
                  })
                : line.sentence}
            </p>
          </div>
        ))}
        {hits.length > visible && (
          <button className={pill} onClick={() => extend((n) => n + 40)}>
            もっと見る
          </button>
        )}
      </div>
    </>
  );
}

export function Reader(props: Props) {
  const client = useQueryClient();
  const { data, error } = useQuery({ queryKey: ["sources"], queryFn: () => post<Source[]>("sources", {}) });
  const [source, select] = useState("");
  const [message, report] = useState("");
  const [busy, setBusy] = useState(false);
  const result = useQuery({
    queryKey: ["source", source],
    enabled: !!source,
    queryFn: async () => {
      const rows = await post<Stored[]>("sources", { source });
      return rows.map(
        (r): Line => ({
          ...r,
          source,
          tokens: JSON.parse(r.tokens),
          patterns: r.patterns ? JSON.parse(r.patterns) : [],
        }),
      );
    },
  });
  async function add(file: File) {
    setBusy(true);
    report("解析中…");
    try {
      if (file.size > 4000000) throw new Error("ファイルが大きすぎます");
      const cues = srt(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      const forms = await client.fetchQuery({
        queryKey: ["forms"],
        staleTime: 600000,
        queryFn: () => post<string[][]>("forms", {}),
      });
      const lines = await timeline(cues, props.words, forms);
      const groups = batches(lines.map((l) => ({ ...l, title: file.name })));
      for (const [i, group] of groups.entries()) {
        report("保存中　" + (i + 1) + " / " + groups.length);
        await post("events", group);
      }
      await client.invalidateQueries({ queryKey: ["sources"] });
      void client.invalidateQueries({ queryKey: ["learning", "profile"] });
      select(lines[0]?.source ?? "");
      report("");
    } catch (reason) {
      report(reason instanceof Error ? reason.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4">
      {source ? (
        <>
          <button className={pill} onClick={() => select("")}>
            字幕一覧
          </button>
          {result.data ? (
            <Transcript {...props} lines={result.data} />
          ) : (
            <p>{result.error ? "読み込めませんでした" : "読み込み中…"}</p>
          )}
        </>
      ) : (
        <>
          <label className={pill + " inline-block cursor-pointer"}>
            字幕を保存 · SRT
            <input
              className="sr-only"
              disabled={busy}
              type="file"
              accept=".srt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void add(file);
              }}
            />
          </label>
          <p role="status" className="my-3 text-sm text-neutral-400">
            {message || (error ? "取得できませんでした" : "")}
          </p>
          {data?.map((s) => (
            <button
              key={s.source}
              disabled={busy}
              className="flex min-h-12 w-full items-center gap-3 border-t border-white/10 text-left"
              onClick={() => select(s.source)}
            >
              <span className="truncate">{s.title || s.source}</span>
              <small className="ml-auto shrink-0">{s.total}件</small>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
