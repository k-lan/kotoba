import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { HeartIcon } from "@phosphor-icons/react/Heart";
import { PlayIcon } from "@phosphor-icons/react/Play";
import { XIcon } from "@phosphor-icons/react/X";
import { levelNames, percent, type ReadWord, type SuggestionChoice, type Token, type VideoKind } from "../../contracts.ts";
import { Button, Choices, Crossfade, fileSource, smoothly } from "../../ui.tsx";
import { WordLink } from "../../words.tsx";
import { coverQuery, send, suggestionsQuery } from "./index.ts";
import { rank, type Ranked } from "./rank.ts";

const kinds = { youtube: "YouTube", anime: "アニメ", drama: "ドラマ", film: "映画" } satisfies Record<VideoKind, string>;
const filters = [{ id: "all", word: "すべて" }, ...Object.entries(kinds).map(([id, word]) => ({ id, word }))];
const few = 4;
const many = 40;

function length({ episodes, minutes }: Ranked) {
  return [episodes > 1 && `全${episodes}話`, minutes > 0 && `${minutes}分`].filter(Boolean).join("・");
}

const pace = (speed: number) => speed < 260 ? "話し方はゆっくり" : speed > 380 ? "話し方は速い" : "話し方は普通の速さ";

function Cover({ id }: { id: number }) {
  const { data } = useQuery(coverQuery(id));
  const source = useMemo(() => data && fileSource(data), [data]);
  return (
    <span className="relative h-14 w-24 shrink-0 overflow-hidden rounded-inner bg-surface">
      {source && <img ref={source} alt="" className="ui-enter size-full object-cover" />}
    </span>
  );
}

function Detail({ video, watch, choose }: { video: Ranked; watch: (id: string) => void; choose: (choice: SuggestionChoice | null) => void }) {
  const again = video.fresh.filter(({ count }) => count > 1).length;
  return (
    <div className="flex flex-col gap-4 px-1 pt-1 pb-5 text-sm sm:pl-29">
      <p>
        {levelNames[video.level]}。知らない単語は{video.fresh.length.toLocaleString()}語で、そのうち{again.toLocaleString()}語は2回以上出ます。
        {video.speed > 0 && pace(video.speed) + "です。"}
      </p>
      {video.fresh.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-subtle">よく出る新しい語</h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 font-card text-lg">
            {video.fresh.slice(0, 12).map(({ word, count }) => (
              <li key={word}>
                <WordLink detail={[word, "", "", "", "", word]}>{word}</WordLink>
                <span className="ml-1 text-xs text-subtle tabular-nums">{count}回</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {video.video && <Button variant="default" size="sm" onClick={() => watch(video.video ?? "")}><PlayIcon size={16} weight="fill" />見る</Button>}
        <Button size="sm" aria-pressed={video.liked} onClick={() => choose(video.liked ? null : "like")}>
          <HeartIcon size={16} weight={video.liked ? "fill" : "regular"} className="text-oak" />好き
        </Button>
        <Button variant="ghost" size="sm" onClick={() => choose("hide")}><XIcon size={16} />興味なし</Button>
      </div>
    </div>
  );
}

export default function Videos({ annotate, watch, loading }: {
  annotate: ((tokens: readonly Token[]) => ReadWord[]) | undefined;
  watch: (id: string) => void;
  loading: ReactNode;
}) {
  const client = useQueryClient();
  const saved = useQuery(suggestionsQuery);
  const [expanded, expand] = useState(false);
  const [kind, show] = useState("all");
  const [selected, select] = useState<number>();
  const videos = useMemo(() => saved.data && annotate && rank(saved.data.videos, saved.data.choices, annotate), [saved.data, annotate]);
  const choice = useMutation({
    mutationFn: ({ id, choice }: { id: number; choice: SuggestionChoice | null }) => send({ action: "choose", id, choice }),
    onMutate: ({ id, choice }) => {
      const before = client.getQueryData(suggestionsQuery.queryKey);
      smoothly(() => client.setQueryData(suggestionsQuery.queryKey, (current) => {
        if (!current) return current;
        const { [id]: _, ...choices } = current.choices;
        return {
          videos: choice === "hide" ? current.videos.filter((video) => video.id !== id) : current.videos,
          choices: choice ? { ...choices, [id]: choice } : choices,
        };
      }));
      return before;
    },
    onError: (_error, _choice, before) => client.setQueryData(suggestionsQuery.queryKey, before),
  });
  const matching = videos?.filter((video) => !expanded || kind === "all" || video.kind === kind) ?? [];
  const list = !!videos?.length && (
    <section aria-labelledby="videosHeading" className="mt-12 sm:mt-16">
      <div className="mb-2 flex min-h-11 items-center justify-between">
        <h2 id="videosHeading" className="text-sm text-subtle">おすすめの動画</h2>
        {videos.length > few && (
          <Button variant="ghost" className="-mr-2 px-2 text-sm text-subtle" aria-expanded={expanded} aria-label={expanded ? "おすすめを閉じる" : "おすすめをすべて見る"}
            onClick={() => smoothly(() => expand(!expanded))}>
            {expanded ? "閉じる" : "すべて見る"}
            <CaretRightIcon className={"transition-transform " + (expanded ? "rotate-90" : "")} />
          </Button>
        )}
      </div>
      {expanded && <Choices label="種類" value={kind} options={filters} className="mb-3 flex flex-wrap gap-1" onChange={(next) => smoothly(() => show(next))} />}
      {choice.isError && <p role="alert" className="mb-2 text-sm text-danger">保存できませんでした。もう一度お試しください。</p>}
      <ul className="divide-y divide-ink/10">
        {matching.slice(0, expanded ? many : few).map((video) => {
          const open = selected === video.id;
          return (
            <li key={video.id}>
              <Button variant="row" size="none" aria-expanded={open} className="w-full gap-3 px-1 py-2.5 sm:gap-5"
                onClick={() => smoothly(() => select(open ? undefined : video.id))}>
                <Cover id={video.id} />
                <span className="min-w-0 flex-1">
                  <span className={"block font-medium " + (open ? "wrap-anywhere" : "truncate")}>{video.title}</span>
                  <span className="block truncate text-sm text-subtle">
                    {[video.channel ?? kinds[video.kind], length(video)].filter(Boolean).join("・")}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-lg font-semibold tabular-nums" aria-label={"理解 " + percent(video.share)}>{percent(video.share)}</span>
                  <span className={"block text-xs " + (video.level === "flow" ? "text-leaf" : "text-subtle")}>{levelNames[video.level]}</span>
                </span>
              </Button>
              {open && <Detail video={video} watch={watch} choose={(next) => choice.mutate({ id: video.id, choice: next })} />}
            </li>
          );
        })}
      </ul>
      {!matching.length && <p className="py-4 text-sm text-subtle">この種類のおすすめはまだありません。</p>}
      {expanded && <p className="mt-3 text-xs text-subtle">％は知っている単語の割合の目安です。単語データ: Jiten (jiten.moe) CC BY-SA 4.0</p>}
    </section>
  );
  return <Crossfade pending={saved.isPending || !!saved.data?.videos.length && !annotate} loading={loading}>{list}</Crossfade>;
}
