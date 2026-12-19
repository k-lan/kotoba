import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CaretLeftIcon, SpeakerHighIcon } from "@phosphor-icons/react";
import type { Word } from "./data.ts";
import {
  detail,
  applyProbe,
  progressQuery,
  pill,
  post,
  record,
  seconds,
  skill,
  type Access,
  type Profile,
  type Progress,
} from "./learning.ts";

const grades = ["", "もう一度", "難しい", "正解", "簡単"];
const date = (at: number) =>
  new Date(at).toLocaleDateString("ja-JP", {
    month: "numeric",
    day: "numeric",
    year: "2-digit",
    timeZone: "Asia/Tokyo",
  });
export function Entry({
  word,
  access,
  progress,
  back,
}: {
  word: Word;
  access: Access;
  progress: Progress | undefined;
  back: () => void;
}) {
  const { data, error } = useQuery({
    queryKey: ["learning", "profile", word.id],
    queryFn: () => post<Profile>("profile", { id: word.id }),
  });
  const [tab, show] = useState("用例");
  const [message, report] = useState("");
  const probe = progress?.byId.get(word.id);
  return (
    <section>
      <div className="flex items-center gap-3">
        <button
          aria-label="一覧に戻る"
          className="grid size-11 place-items-center rounded-full bg-white/10"
          onClick={() => {
            access.stop();
            back();
          }}
        >
          <CaretLeftIcon size={20} />
        </button>
        <button
          className="min-w-0 text-left wrap-anywhere"
          onClick={(e) => access.lookup(detail(word), e.currentTarget)}
        >
          <strong className="font-serif text-3xl">{word.word}</strong>
          <span className="ml-2 text-neutral-400">{word.reading !== word.word && word.reading}</span>
        </button>
        <small className="ml-auto shrink-0 text-emerald-200">{progress?.category(word.id)}</small>
      </div>
      {!data ? (
        <p className="my-5">{error ? "取得できませんでした" : "読み込み中…"}</p>
      ) : (
        <>
          <div className="my-4 grid gap-2 rounded-2xl bg-white/5 p-4 text-sm">
            {data.skills.map((s) => (
              <div key={s.skill}>
                <div className="flex justify-between">
                  <span>{skill(s.skill)}</span>
                  <span>
                    正解 {s.passed} / {s.total}
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  平均　表示まで {seconds(s.latency)}　評価まで {seconds(s.duration)}
                </p>
              </div>
            ))}
            {data.forecast.map((f, i) => (
              <p className="text-xs text-emerald-200" key={i}>
                {skill(f.skill)} · 推定想起率 {f.recall}%　次回 {date(f.due)}
              </p>
            ))}
            {!data.skills.length && <span>復習記録なし</span>}
            {probe && (
              <p>
                別の例文　{probe.hits} / {probe.trials}
              </p>
            )}
            <p className="text-xs text-neutral-400">
              用例 {data.contexts.length}
              {data.contexts.length === 100 ? "+" : ""}　参照{" "}
              {data.actions.find((a) => a.kind === "lookup")?.total ?? 0}回　遭遇{" "}
              {data.contexts.reduce((n, c) => n + c.exposures, 0)}回
            </p>
          </div>
          <div className="mb-2 flex gap-2">
            {["用例", "履歴"].map((t) => (
              <button
                className={pill}
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  access.stop();
                  show(t);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <p role="status" className="text-xs text-neutral-400">
            {message}
          </p>
          <div
            className="max-h-[40dvh] divide-y divide-white/10 overflow-y-auto overscroll-contain"
            key={tab}
          >
            {tab === "用例" ? (
              data.contexts.length ? (
                data.contexts.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="mb-1 truncate text-xs text-neutral-400">
                        {c.card ? (c.target ? "復習カード" : "関連カード") : c.source}
                        {c.speaker ? " · " + c.speaker : ""}
                        {c.start != null
                          ? " · " +
                            Math.floor(c.start / 60000) +
                            ":" +
                            String(Math.floor(c.start / 1000) % 60).padStart(2, "0")
                          : ""}
                      </p>
                      <p className="font-serif text-lg wrap-anywhere">{access.clean(c.sentence)}</p>
                    </div>
                    {c.audio && (
                      <button
                        aria-label="例文を再生"
                        className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10"
                        onClick={() => {
                          if (c.audio) access.play(c.audio, report);
                          void record(access.session, "examplePlay", {
                            wordId: word.id,
                            context: c.id,
                          }).catch(() => undefined);
                        }}
                      >
                        <SpeakerHighIcon size={20} />
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="py-4">用例なし</p>
              )
            ) : data.history.length ? (
              data.history.map((r, i) => (
                <div key={i} className="py-3 text-sm">
                  <div className="flex justify-between">
                    <span>
                      {date(r.atMs)}　{skill(r.skill)}
                    </span>
                    <span className={r.rating === 1 ? "text-red-300" : "text-emerald-200"}>
                      {grades[r.rating]}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-neutral-400">
                    表示 {seconds(r.reveal)}　評価 {seconds(r.duration)}　{r.hint ? "画像　" : ""}
                    {r.replays ? "再生 " + r.replays + "　" : ""}
                    {r.lookups ? "参照 " + r.lookups : ""}
                  </div>
                </div>
              ))
            ) : (
              <p className="py-4">履歴なし</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function Habits({ progress }: { progress: Progress }) {
  const trials = [...progress.byId.values()];
  const total = trials.reduce((n, p) => n + p.trials, 0);
  return (
    <div className="mt-5 grid gap-4">
      <h3 className="text-sm text-neutral-400">過去30日間 · 正解率と平均表示時間</h3>
      {!progress.habits.length && <p>記録なし</p>}
      {progress.habits.map((h) => (
        <div key={h.skill + h.mode}>
          <div className="flex justify-between text-sm">
            <span>
              {skill(h.skill)} ·{" "}
              {h.mode === "hint" ? "画像あり" : h.mode === "replay" ? "再生あり" : "ヒントなし"}
            </span>
            <span>
              {h.passed}/{h.total}　{seconds(h.latency)}
            </span>
          </div>
          <progress className="h-1.5 w-full accent-emerald-200" value={h.passed} max={h.total} />
        </div>
      ))}
      {total > 0 && (
        <p>
          別の例文 · 累計　{trials.reduce((n, p) => n + p.hits, 0)} / {total}
        </p>
      )}
    </div>
  );
}

type Clip = { wordId: string; id: string; sentence: string; audio: string };
export function Practice({ access, progress, words }: { access: Access; progress: Progress; words: Word[] }) {
  const client = useQueryClient();
  const [ids] = useState(() => progress.ids.slice(0, 12000));
  const { data, error } = useQuery({
    queryKey: ["learning", "practice", ids],
    queryFn: () => post<Clip[]>("practice", { ids }),
    staleTime: Infinity,
  });
  const [index, next] = useState(0);
  const [message, report] = useState("");
  const [shown, reveal] = useState(false);
  const [saving, save] = useState(false);
  const [timing, setTiming] = useState({ start: 0, replays: 0, elapsed: 0 });
  if (!data) return <p className="my-6">{error ? "取得できませんでした" : "読み込み中…"}</p>;
  const clip = data[index];
  const word = words.find((w) => w.id === clip?.wordId);
  if (!clip || !word)
    return <p className="my-10 text-center">{index ? "練習完了" : "別の音声はありません"}</p>;
  async function grade(passed: boolean, current: Clip) {
    if (saving) return;
    access.stop();
    save(true);
    try {
      await record(access.session, "probe", {
        wordId: current.wordId,
        context: current.id,
        passed,
        elapsed: timing.elapsed > 60000 ? null : timing.elapsed,
        replays: timing.replays,
      });
      next((i) => i + 1);
      reveal(false);
      report("");
      setTiming({ start: 0, replays: 0, elapsed: 0 });
      client.setQueryData(progressQuery.queryKey, (old) =>
        old ? applyProbe(old, current.wordId, passed) : old,
      );
    } catch {
      report("保存できませんでした。もう一度お試しください。");
    } finally {
      save(false);
    }
  }
  return (
    <div className="flex min-h-72 flex-col items-center gap-6 py-5 text-center">
      <small className="text-neutral-400">
        別の例文 · {index + 1} / {data.length}
      </small>
      <button
        aria-label="音声を聞く"
        className="grid size-16 place-items-center rounded-full bg-white/10"
        onClick={() => {
          if (!shown)
            setTiming((t) => ({
              ...t,
              start: t.start || performance.now(),
              replays: t.start ? t.replays + 1 : 0,
            }));
          access.play(clip.audio, report);
        }}
      >
        <SpeakerHighIcon size={30} />
      </button>
      <p role="status" className="text-sm empty:hidden">
        {message}
      </p>
      {!shown ? (
        <button
          className={pill}
          disabled={!timing.start || !!message}
          onClick={() => {
            setTiming((t) => ({ ...t, elapsed: Math.round(performance.now() - t.start) }));
            reveal(true);
          }}
        >
          例文を確認
        </button>
      ) : (
        <>
          <div>
            <p className="mb-3 font-serif text-xl">{access.clean(clip.sentence)}</p>
            <button
              className="text-emerald-200"
              onClick={(e) => access.lookup(detail(word), e.currentTarget)}
            >
              {word.word}　{word.word !== word.reading && word.reading}
            </button>
          </div>
          <div className="flex gap-2">
            <button disabled={saving} className={pill} onClick={() => void grade(false, clip)}>
              聞き取れなかった
            </button>
            <button disabled={saving} className={pill} aria-pressed onClick={() => void grade(true, clip)}>
              聞き取れた
            </button>
          </div>
        </>
      )}
    </div>
  );
}
