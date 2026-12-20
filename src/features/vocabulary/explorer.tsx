import { api } from "../../contracts.ts";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import type { Word } from "./data.ts";
import {
  detail,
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
  children,
}: {
  children: ReactNode;
  word: Word;
  access: Access;
  progress: Progress | undefined;
  back: () => void;
}) {
  const { data, error } = useQuery({
    queryKey: ["learning", "profile", word.id],
    queryFn: () => post<Profile>(api.profile, { id: word.id }),
  });
  const [tab, show] = useState("用例");
  const [message, report] = useState("");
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
          <strong className="text-3xl">{word.word}</strong>
          <span className="ml-2 text-neutral-400">{word.reading !== word.word && word.reading}</span>
        </button>
        <small className="ml-auto shrink-0 text-emerald-200">{progress?.category(word.id)}</small>
      </div>
      <div className="mt-3">{children}</div>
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
            <p className="text-xs text-neutral-400">
              用例 {data.contexts.length}
              {data.contexts.length === 100 ? "+" : ""}　参照{" "}
              {data.actions.find((a) => a.kind === "lookup")?.total ?? 0}回　辞書 {data.actions.find((a) => a.kind === "dictionaryOpen")?.total ?? 0}回　遭遇{" "}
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
                      <p className="text-lg wrap-anywhere">{access.clean(c.sentence)}</p>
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
