import { useRef, useState } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import { useQuery } from "@tanstack/react-query";
import type { PitchHistory, PitchShape } from "../../contracts.ts";
import { Button, Crossfade, Loading, Retry, smoothly, useWindowKey } from "../../ui.tsx";
import { PitchLine } from "../../words.tsx";
import { nextQuestion, pairs, type Question } from "./pairs.ts";
import { pitchQuery } from "./queries.ts";

interface Props {
  play: (clip: string, report: (text: string) => void) => Promise<void>;
  stop: () => void;
  prepare: (clip: string) => void;
  record: (kind: string, data: object) => Promise<void>;
}

type Reply = Question & { correct: boolean; skipped?: boolean };

const shapeNames: Record<PitchShape, string> = { flat: "下がらない", first: "最初で下がる", middle: "途中で下がる" };
const pause = 900;
const quiet = () => undefined;

function describe(reading: string, drop: number) {
  return reading + (drop ? "、" + drop + "拍目のあとで下がる" : "、下がらない");
}

function Scores({ history }: { history: PitchHistory }) {
  if (!history.scores.length) return null;
  return (
    <section aria-label="最近の正答率" className="mt-10 max-w-md text-sm">
      <h2 className="mb-3 text-xs text-subtle">最近の正答率 · 今日 {history.today}問</h2>
      {history.scores.map(({ shape, total, correct }) => {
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

function Quiz({ first, choose, play, prepare, record, finish }: Pick<Props, "play" | "prepare" | "record"> & {
  first: Question;
  choose: (asked: string[], replies: Reply[]) => Question | undefined;
  finish: (replies: Reply[]) => void;
}) {
  const [question, setQuestion] = useState(first);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [picked, pick] = useState<number>();
  const [message, report] = useState("");
  const [round] = useState(() => crypto.randomUUID());
  const since = useRef(performance.now());
  const shown = useRef(since.current);
  const replays = useRef(0);
  const heard = useRef([first.asked.clip]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [leaving] = useState(() => () => () => clearTimeout(timer.current));
  const { pair: { reading, choices }, asked, other } = question;
  const reply = picked === undefined ? undefined : replies.at(-1);
  const missed = reply && !reply.correct;

  function next(replies: Reply[]) {
    clearTimeout(timer.current);
    const following = choose(heard.current, replies);
    if (!following) return finish(replies);
    heard.current.push(following.asked.clip);
    replays.current = 0;
    shown.current = performance.now();
    pick(undefined);
    setQuestion(following);
    void play(following.asked.clip, report);
    prepare(following.other.clip);
  }
  function answer(drop: number) {
    if (picked !== undefined || !choices.some((choice) => choice.drop === drop)) return;
    const now = performance.now();
    const correct = drop === asked.drop;
    const answered = [...replies, { ...question, correct }];
    void record("pitch", {
      level: "pair", word: asked.word, reading, clip: asked.clip, drop: asked.drop, other: other.word, otherDrop: other.drop, answer: drop, correct,
      round, position: answered.length, replays: replays.current,
      answerMs: Math.round(now - shown.current), durationMs: Math.round(Math.min(60000, now - since.current)),
    });
    since.current = now;
    setReplies(answered);
    pick(drop);
    if (correct) timer.current = setTimeout(() => next(answered), pause);
  }
  function choice(drop: number) {
    const chosen = choices.find((choice) => choice.drop === drop);
    if (missed && chosen) void play(chosen.clip, report);
    else answer(drop);
  }
  function replay() {
    if (!reply) replays.current++;
    void play(asked.clip, report);
  }
  function skip(clip: string, word: string) {
    void record("pitchSkip", { level: "pair", word, reading, clip, round });
    const kept = replies.map((reply) => (reply.asked.clip === clip || reply.other.clip === clip ? { ...reply, skipped: true } : reply));
    setReplies(kept);
    next(kept);
  }
  useWindowKey((event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || document.querySelector('[role="dialog"], [role="menu"]')) return;
    if (event.target instanceof HTMLElement && event.target.closest("input, textarea")) return;
    if (event.key === "r") replay();
    else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (reply) next(replies);
    } else if (/^\d$/.test(event.key)) choice(Number(event.key));
  });

  const counted = replies.filter(({ skipped }) => !skipped);
  return (
    <section ref={leaving} aria-label="アクセントの問題" className="mx-auto flex w-full max-w-md flex-1 flex-col items-center">
      <div className="flex w-full items-center justify-between text-sm text-subtle tabular-nums">
        <span>正解 {counted.filter(({ correct }) => correct).length} / {counted.length}</span>
        <Button variant="ghost" size="sm" onClick={() => finish(replies)}>終了</Button>
      </div>
      <p className="mt-2 font-card text-4xl sm:mt-8">{reading}</p>
      <Button className="mt-5" onClick={replay}><SpeakerHighIcon size={20} />もう一度聞く</Button>
      <p role="status" className="mt-2 min-h-5 text-sm text-subtle">{message}</p>
      <div className="mt-4 grid w-full gap-2">
        {choices.map(({ word, meaning, drop, clip }) => {
          const mark = !reply ? "" : drop === asked.drop ? "bg-leaf/15 ring-2 ring-leaf" : drop === picked ? "bg-danger/10 ring-2 ring-danger" : "opacity-50";
          return (
            <Button key={clip} aria-label={describe(reading, drop)} disabled={reply?.correct} className={"relative h-auto min-h-16 flex-col gap-1 rounded-panel py-3 font-card text-2xl disabled:opacity-100 " + mark} onClick={() => choice(drop)}>
              <kbd aria-hidden className="absolute top-1/2 left-4 -translate-y-1/2 font-sans text-xs text-subtle max-sm:hidden">{drop}</kbd>
              <PitchLine reading={reading} drop={drop} />
              {reply && <span className="ui-enter text-sm">{word}　<span lang="en" className="font-sans text-subtle">{meaning}</span></span>}
              {missed && <SpeakerHighIcon aria-hidden size={18} className="absolute top-1/2 right-4 -translate-y-1/2 text-oak" />}
            </Button>
          );
        })}
      </div>
      <p role="status" className={"mt-4 min-h-6 font-semibold " + (reply?.correct ? "text-leaf" : "text-danger")}>{reply && (reply.correct ? "正解" : "不正解")}</p>
      {missed && (
        <div className="ui-enter flex w-full flex-col items-center gap-1 text-center">
          <p className="text-sm text-subtle">押すと聞き比べられます。</p>
          <Button variant="default" size="lg" className="sticky bottom-4 mt-3" onClick={() => next(replies)}>
            次へ<ArrowRightIcon size={19} weight="bold" />
          </Button>
          <Button variant="link" size="sm" className="mt-2 text-subtle" onClick={() => skip(asked.clip, asked.word)}>音声がおかしい</Button>
        </div>
      )}
      {!!counted.length && (
        <ul aria-label="これまでの答え" className="mt-6 flex w-full flex-wrap justify-center gap-2">
          {counted.slice(-8).reverse().map(({ asked, pair, correct }, i) => (
            <li key={counted.length - i}>
              <Button size="sm" aria-label={describe(pair.reading, asked.drop) + (correct ? "、正解" : "、不正解")} className={"font-card ring-1 " + (correct ? "ring-leaf" : "ring-danger")} onClick={() => void play(asked.clip, report)}>
                <PitchLine reading={pair.reading} drop={asked.drop} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Credits() {
  const link = (href: string, name: string) => <a href={href} target="_blank" rel="noreferrer" className="underline">{name}</a>;
  return (
    <p className="mt-10 max-w-md text-xs text-subtle">
      音声：{link("https://github.com/tofugu/japanese-vocabulary-pronunciation-audio", "Tofugu / WaniKani")}（{link("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0")}）、
      {link("https://kanjialive.com", "Kanji alive")}（{link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}）。前後の無音と音量を調整しています。
    </p>
  );
}

export function PitchPage({ play, stop, prepare, record }: Props) {
  const history = useQuery(pitchQuery);
  const [first, setFirst] = useState<Question>();
  const [result, setResult] = useState<Reply[]>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(new Set<Promise<void>>());
  const [leaving] = useState(() => () => stop);

  function save(kind: string, data: object) {
    const pending = record(kind, data).finally(() => saving.current.delete(pending));
    saving.current.add(pending);
    return pending;
  }
  function choose(asked: string[], replies: Reply[]) {
    if (!history.data) return;
    const { last, skipped } = history.data;
    const answered = replies.map(({ asked, correct }, i) => ({ clip: asked.clip, correct: Number(correct), at: Date.now() + i }));
    const removed = replies.filter(({ skipped }) => skipped).map(({ asked }) => asked.clip);
    return nextQuestion(pairs, [...last, ...answered], new Set([...skipped, ...removed]), asked);
  }
  function start() {
    const question = choose([], []);
    if (!question) return;
    void play(question.asked.clip, quiet);
    prepare(question.other.clip);
    smoothly(() => {
      setResult(undefined);
      setFirst(question);
    });
  }
  async function finish(replies: Reply[]) {
    stop();
    setBusy(true);
    smoothly(() => {
      setFirst(undefined);
      setResult(replies.filter(({ skipped }) => !skipped));
    });
    await Promise.all(saving.current);
    await history.refetch();
    setBusy(false);
  }

  const missed = result?.filter(({ correct }) => !correct) ?? [];
  return (
    <div
      ref={leaving}
      id="pitchPage"
      className="mx-auto flex w-full max-w-[calc(var(--container-page)+3rem)] flex-1 flex-col px-6 pt-[clamp(1rem,5dvh,3rem)] pb-8"
    >
      {first ? (
        <Quiz first={first} choose={choose} play={play} prepare={prepare} record={save} finish={(replies) => void finish(replies)} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold">アクセント</h1>
          <p className="mt-2 text-subtle">同じ読みの二つの言葉から一つが流れます。聞こえた高さの形を選びます。</p>
          {!!result?.length && (
            <section aria-label="結果" className="ui-enter mt-8 max-w-md rounded-panel bg-surface p-5">
              <p className="font-card text-3xl font-medium text-oak tabular-nums">{result.length - missed.length} / {result.length} 正解</p>
              {missed.map(({ pair, asked, other }, i) => (
                <div key={i} className="mt-3 flex flex-wrap items-center gap-2 font-card text-lg">
                  {[asked, other].map(({ word, drop, clip }) => (
                    <Button key={clip} variant="ghost" className="gap-2" onClick={() => void play(clip, quiet)}>
                      <SpeakerHighIcon aria-label="聞く" size={18} className="shrink-0 text-oak" />
                      {word}　<PitchLine reading={pair.reading} drop={drop} />
                    </Button>
                  ))}
                </div>
              ))}
            </section>
          )}
          <Retry query={history} className="mt-6">問題を読み込めませんでした。再試行</Retry>
          {!history.isError && (
            <Crossfade pending={!history.data} className="mt-6" loading={<Loading><span className="skeleton block h-14 w-40" /></Loading>}>
              {history.data && (
                <>
                  <Button variant="default" size="lg" disabled={busy || history.isFetching} onClick={start}>
                    {result ? "もう一度" : "始める"}<ArrowRightIcon size={19} weight="bold" />
                  </Button>
                  <Scores history={history.data} />
                </>
              )}
            </Crossfade>
          )}
          <Credits />
        </>
      )}
    </div>
  );
}
