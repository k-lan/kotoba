import { useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import { useQuery } from "@tanstack/react-query";
import { moraOf, type PitchLevel, type PitchRound, type PitchShape, type PitchWord } from "../../contracts.ts";
import { Button, Choices, Crossfade, Loading, Retry, smoothly, useWindowKey } from "../../ui.tsx";
import { PitchLine } from "../../words.tsx";
import { pitchQuery } from "./queries.ts";

interface Props {
  play: (clip: string, report: (text: string) => void) => Promise<void>;
  stop: () => void;
  prepare: (clip: string) => void;
  record: (kind: string, data: object) => Promise<void>;
}

type Reply = { word: PitchWord; correct: boolean; skipped?: boolean };

const offered: PitchLevel[] = ["drop"];
const allLevels: { id: PitchLevel; word: string; help: string }[] = [
  { id: "drop", word: "下がる？", help: "単語を聞いて、途中で音が下がるかどうかを選びます。" },
  { id: "place", word: "どこで？", help: "単語を聞いて、どの音のあとで下がるかを選びます。" },
];
const levels = allLevels.filter(({ id }) => offered.includes(id));
const shapeNames: Record<PitchShape, string> = { flat: "下がらない", first: "最初で下がる", middle: "途中で下がる" };

function choices(level: PitchLevel, { reading }: PitchWord): { id: string; label: ReactNode; name?: string; matches: (drop: number) => boolean }[] {
  if (level === "drop") return [
    { id: "0", label: "下がらない", matches: (drop) => drop === 0 },
    { id: "1", label: "下がる", matches: (drop) => drop > 0 },
  ];
  const mora = moraOf(reading);
  return Array.from({ length: mora.length }, (_, i) => ({
    id: String(i),
    label: <PitchLine reading={reading} drop={i} />,
    name: i ? "「" + mora[i - 1] + "」のあとで下がる" : "下がらない",
    matches: (drop) => drop === i,
  }));
}

function Scores({ round }: { round: PitchRound }) {
  if (!round.scores.length) return null;
  return (
    <section aria-label="最近の正答率" className="mt-10 max-w-md text-sm">
      <h2 className="mb-3 text-xs text-subtle">最近の正答率 · 今日 {round.today}問</h2>
      {round.scores.map(({ shape, total, correct }) => {
        const rate = Math.round((100 * correct) / total) + "%";
        return (
          <div key={shape} className="mt-3 grid grid-cols-[6.5rem_1fr_3rem] items-center gap-2 tabular-nums">
            {shapeNames[shape]}
            <span className="h-2 overflow-hidden rounded-full bg-track">
              <span className="grow-bar block h-full rounded-full bg-oak" style={{ width: rate }} />
            </span>
            <span className="text-right">{rate}</span>
          </div>
        );
      })}
    </section>
  );
}

function Quiz({ level, words, play, prepare, record, finish }: Pick<Props, "play" | "prepare" | "record"> & {
  level: PitchLevel;
  words: PitchWord[];
  finish: (replies: Reply[]) => void;
}) {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, pick] = useState<string>();
  const [message, report] = useState("");
  const since = useRef(performance.now());
  const shown = useRef(since.current);
  const [round] = useState(() => crypto.randomUUID());
  const replays = useRef(0);
  const word = words[index];
  if (!word) return null;
  const { drop, reading, clip } = word;
  const mora = moraOf(reading);
  const options = choices(level, word);
  const reply = picked === undefined ? undefined : replies.at(-1);

  function answer(id: string) {
    const option = options.find((option) => option.id === id);
    if (!word || !option || picked !== undefined) return;
    const now = performance.now();
    const correct = option.matches(drop);
    void record("pitch", {
      word: word.word, reading, clip, drop, level, answer: Number(id), correct,
      round, position: index + 1, replays: replays.current,
      answerMs: Math.round(now - shown.current), durationMs: Math.round(Math.min(60000, now - since.current)),
    });
    since.current = now;
    setReplies([...replies, { word, correct }]);
    pick(id);
    if (!correct) void play(clip, report);
  }
  function next() {
    const following = words[index + 1];
    if (!following) return finish(replies);
    replays.current = 0;
    shown.current = performance.now();
    pick(undefined);
    setIndex(index + 1);
    void play(following.clip, report);
    const after = words[index + 2];
    if (after) prepare(after.clip);
  }
  function replay() {
    replays.current++;
    void play(clip, report);
  }
  function skip() {
    if (!reply) return;
    void record("pitchSkip", { word: word?.word, reading, clip, drop, level, round });
    setReplies([...replies.slice(0, -1), { ...reply, skipped: true }]);
  }
  useWindowKey((event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || document.querySelector('[role="dialog"], [role="menu"]')) return;
    if (event.target instanceof HTMLElement && event.target.closest("input, textarea")) return;
    if (event.key === "r") replay();
    else if (event.key === " " || event.key === "Enter") {
      if (picked === undefined) return;
      event.preventDefault();
      next();
    } else answer(event.key);
  });

  return (
    <section aria-label="アクセントの問題" className="mx-auto flex w-full max-w-md flex-1 flex-col items-center">
      <div className="flex w-full items-center justify-between text-sm text-subtle tabular-nums">
        <span>{index + 1} / {words.length}</span>
        <Button variant="ghost" size="sm" onClick={() => finish(replies)}>終了</Button>
      </div>
      <p className="mt-2 font-card text-4xl sm:mt-8">{reading}</p>
      <Button className="mt-5" onClick={replay}><SpeakerHighIcon size={20} />もう一度聞く</Button>
      <p role="status" className="mt-2 min-h-5 text-sm text-subtle">{message}</p>
      <div className={"mt-4 grid w-full gap-2 " + (level === "drop" ? "grid-cols-2" : "")}>
        {options.map(({ id, label, name, matches }) => {
          const right = matches(drop);
          const mark = !reply ? "" : right ? "bg-leaf/15 ring-2 ring-leaf" : id === picked ? "bg-danger/10 ring-2 ring-danger" : "opacity-50";
          return (
            <Button key={id} aria-label={name} disabled={!!reply} className={"relative min-h-12 rounded-panel font-card sm:min-h-14 text-xl disabled:opacity-100 " + mark} onClick={() => answer(id)}>
              <kbd aria-hidden className="absolute left-4 font-sans text-xs text-subtle max-sm:hidden">{id}</kbd>
              {label}
            </Button>
          );
        })}
      </div>
      {reply && (
        <div className="ui-enter mt-6 flex w-full flex-col items-center gap-1 text-center">
          <p role="status" className={"font-semibold " + (reply.correct ? "text-leaf" : "text-danger")}>{reply.correct ? "正解" : "不正解"}</p>
          <p className="font-card text-2xl">{word.word}　<PitchLine reading={reading} drop={drop} /></p>
          <p className="text-sm text-subtle">{drop ? "「" + mora[drop - 1] + "」のあとで下がります。" : "最後まで下がりません。"}</p>
          {word.meaning && <p lang="en" className="text-sm text-subtle">{word.meaning}</p>}
          <Button variant="default" size="lg" className="sticky bottom-4 mt-4" onClick={next}>
            {index + 1 < words.length ? "次へ" : "結果を見る"}<ArrowRightIcon size={19} weight="bold" />
          </Button>
          <Button variant="link" size="sm" className="text-subtle" disabled={reply.skipped} onClick={skip}>
            {reply.skipped ? "この音声は今後出ません" : "音声がおかしい"}
          </Button>
        </div>
      )}
    </section>
  );
}

export function PitchPage({ play, stop, prepare, record }: Props) {
  const [level, setLevel] = useState<PitchLevel>(() => levels.find(({ id }) => id === localStorage.getItem("pitchLevel"))?.id ?? "drop");
  const round = useQuery(pitchQuery(level));
  const [words, setWords] = useState<PitchWord[]>();
  const [result, setResult] = useState<Reply[]>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(new Set<Promise<void>>());
  const help = levels.find(({ id }) => id === level)?.help;

  function save(kind: string, data: object) {
    const pending = record(kind, data).finally(() => saving.current.delete(pending));
    saving.current.add(pending);
    return pending;
  }
  function start() {
    const list = round.data?.words;
    const [first, second] = list ?? [];
    if (!list || !first) return;
    void play(first.clip, () => undefined);
    if (second) prepare(second.clip);
    smoothly(() => {
      setResult(undefined);
      setWords(list);
    });
  }
  async function finish(replies: Reply[]) {
    stop();
    setBusy(true);
    smoothly(() => {
      setWords(undefined);
      setResult(replies.filter(({ skipped }) => !skipped));
    });
    await Promise.all(saving.current);
    await round.refetch();
    setBusy(false);
  }
  function change(next: string) {
    const chosen = levels.find(({ id }) => id === next);
    if (!chosen) return;
    localStorage.setItem("pitchLevel", chosen.id);
    setLevel(chosen.id);
    setResult(undefined);
  }

  const missed = result?.filter(({ correct }) => !correct) ?? [];
  return (
    <div
      ref={() => stop}
      id="pitchPage"
      className="mx-auto flex w-full max-w-[calc(var(--container-page)+3rem)] flex-1 flex-col px-6 pt-[clamp(1rem,5dvh,3rem)] pb-8"
    >
      {words ? (
        <Quiz key={words[0]?.clip} level={level} words={words} play={play} prepare={prepare} record={save} finish={(replies) => void finish(replies)} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold">アクセント</h1>
          {levels.length > 1 && <Choices label="問題の種類" value={level} options={levels} className="mt-4 -ml-3" onChange={change} />}
          <p className="mt-2 text-subtle">{help}</p>
          {!!result?.length && (
            <section aria-label="結果" className="ui-enter mt-8 max-w-md rounded-panel bg-surface p-5">
              <p className="font-card text-3xl font-medium text-oak tabular-nums">{result.length - missed.length} / {result.length} 正解</p>
              {missed.map(({ word }) => (
                <button key={word.clip} type="button" className="mt-3 flex w-full items-center gap-3 text-left font-card text-lg" onClick={() => void play(word.clip, () => undefined)}>
                  <SpeakerHighIcon aria-label="聞く" size={18} className="shrink-0 text-oak" />
                  {word.word}　<PitchLine reading={word.reading} drop={word.drop} />
                </button>
              ))}
            </section>
          )}
          <Retry query={round} className="mt-6">問題を読み込めませんでした。再試行</Retry>
          {!round.isError && (
            <Crossfade pending={!round.data} className="mt-6" loading={<Loading><span className="skeleton block h-14 w-40" /></Loading>}>
              {round.data && (round.data.words.length ? (
                <>
                  <Button variant="default" size="lg" disabled={busy || round.isFetching} onClick={start}>
                    {result ? "もう一度" : "始める"}<ArrowRightIcon size={19} weight="bold" />
                  </Button>
                  <Scores round={round.data} />
                </>
              ) : <p>発音の音声とアクセントがある単語がまだありません。</p>)}
            </Crossfade>
          )}
        </>
      )}
    </div>
  );
}
