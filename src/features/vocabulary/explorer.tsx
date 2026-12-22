import { api } from "../../contracts.ts";
import { useState, type ReactNode } from "react";
import { Button, Crossfade, smoothly, ToggleGroup, ToggleGroupItem } from "../../ui.tsx";
import { useQuery } from "@tanstack/react-query";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import type { Word } from "./data.ts";
import { EntryLoading } from "./loading.tsx";
import {
  detail,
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
  const recall = data?.forecast.length
    ? data.forecast.reduce((sum, f) => sum + f.recall, 0) / data.forecast.length
    : undefined;
  const level = recall === undefined ? undefined : Math.max(1, Math.min(5, Math.round(recall / 20)));
  const voice = data?.contexts.find((c) => c.audio);
  return (
    <section>
      <div className="flex items-center gap-3">
        <Button
          aria-label="一覧に戻る"
          size="icon"
          onClick={() => {
            access.stop();
            back();
          }}
        >
          <CaretLeftIcon size={20} />
        </Button>
        <Button
          variant="row"
          size="none"
          className="min-w-0 shrink items-baseline px-2 py-1 wrap-anywhere"
          onClick={(e) => access.lookup(detail(word), e.currentTarget)}
        >
          <strong className="font-card text-5xl leading-tight font-semibold text-oak sm:text-6xl">{word.word}</strong>
          <span className="ml-3 text-subtle">{word.reading !== word.word && word.reading}</span>
        </Button>
        {voice?.audio && (
          <Button
            aria-label="再生"
            variant="default"
            size="icon"
            className="ui-enter shrink-0"
            onClick={() => {
              if (voice.audio) access.play(voice.audio, report);
            }}
          >
            <SpeakerHighIcon size={20} weight="fill" />
          </Button>
        )}
        <span className="ml-auto flex shrink-0 flex-col items-end gap-2">
          {level !== undefined && (
            <span role="img" aria-label={"推定想起率 " + Math.round(recall ?? 0) + "%"} className="ui-enter flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={"size-2 rounded-full " + (n <= level ? "bg-leaf" : "bg-track")} />
              ))}
            </span>
          )}
          <small className="text-leaf">{progress?.category(word.id)}</small>
        </span>
      </div>
      <div className="mt-3">{children}</div>
      {error && !data ? <p className="my-5">取得できませんでした</p> : (
      <Crossfade pending={!data} loading={<EntryLoading />}>
        {data && <>
          <div className="my-4 grid gap-2 rounded-panel bg-surface p-4 text-sm">
            {data.skills.map((s) => (
              <div key={s.skill}>
                <div className="flex justify-between">
                  <span>{skill(s.skill)}</span>
                  <span>
                    正解 {s.passed} / {s.total}
                  </span>
                </div>
                <p className="mt-1 text-xs text-subtle">
                  平均　表示まで {seconds(s.latency)}　評価まで {seconds(s.duration)}
                </p>
              </div>
            ))}
            {data.forecast.map((f, i) => (
              <p className="text-xs text-leaf" key={i}>
                {skill(f.skill)} · 推定想起率 {f.recall}%　次回 {date(f.due)}
              </p>
            ))}
            {!data.skills.length && <span>復習記録なし</span>}
            <p className="text-xs text-subtle">
              用例 {data.contexts.length}
              {data.contexts.length === 100 ? "+" : ""}　参照{" "}
              {data.actions.find((a) => a.kind === "lookup")?.total ?? 0}回　辞書 {data.actions.find((a) => a.kind === "dictionaryOpen")?.total ?? 0}回　遭遇{" "}
              {data.contexts.reduce((n, c) => n + c.exposures, 0)}回
            </p>
          </div>
          <ToggleGroup
            type="single"
            aria-label="表示"
            value={tab}
            className="mb-2 justify-start gap-1.5"
            onValueChange={(t) => {
              if (!t) return;
              access.stop();
              smoothly(() => show(t));
            }}
          >
            {["用例", "履歴"].map((t) => (
              <ToggleGroupItem key={t} value={t}>
                {t}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p role="status" className="text-xs text-subtle">
            {message}
          </p>
          <div
            className="-mx-1 max-h-[40dvh] divide-y divide-ink/10 overflow-y-auto overscroll-contain px-1"
            key={tab}
          >
            {tab === "用例" ? (
              data.contexts.length ? (
                data.contexts.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="mb-1 truncate text-xs text-subtle">
                        {c.card ? (c.target ? "復習カード" : "関連カード") : c.source}
                        {c.speaker ? " · " + c.speaker : ""}
                        {c.start != null
                          ? " · " +
                            Math.floor(c.start / 60000) +
                            ":" +
                            String(Math.floor(c.start / 1000) % 60).padStart(2, "0")
                          : ""}
                      </p>
                      <p className="font-card text-lg wrap-anywhere">{access.clean(c.sentence)}</p>
                    </div>
                    {c.audio && (
                      <Button
                        aria-label="例文を再生"
                        size="icon"
                        onClick={() => {
                          if (c.audio) access.play(c.audio, report);
                          void record(access.session, "examplePlay", {
                            wordId: word.id,
                            context: c.id,
                          }).catch(() => undefined);
                        }}
                      >
                        <SpeakerHighIcon size={20} />
                      </Button>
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
                    <span className={r.rating === 1 ? "text-danger" : "text-leaf"}>
                      {grades[r.rating]}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-subtle">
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
        </>}
      </Crossfade>
      )}
    </section>
  );
}
