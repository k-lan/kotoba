import { useState } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { YoutubeLogoIcon } from "@phosphor-icons/react/YoutubeLogo";
import { Button, Input } from "../../ui.tsx";
import { youtubeLink } from "./youtube.ts";

interface Props {
  choose: () => void;
  write: () => void;
  open: (video: { id: string; start: number }) => void;
}

const source =
  "group min-h-32 flex-1 flex-col items-start gap-1.5 rounded-2xl border border-white/10 px-5 py-5 text-left transition-colors hover:border-mint/35 hover:bg-white/8 sm:min-h-42 sm:px-7";
const heading = "mb-2 flex w-full items-center justify-between text-mint sm:mb-4";
const arrow = (
  <ArrowRightIcon
    size={22}
    className="text-subtle transition-transform group-hover:translate-x-1 group-hover:text-mint"
  />
);

export function Sources({ choose, write, open }: Props) {
  const desktop = window.kotoba;
  const hosted = !desktop && location.hostname === "fluffest.com";
  const phone = hosted && matchMedia("(pointer: coarse) and (max-width: 960px)").matches;
  const [expanded, expand] = useState(false);
  const [link, setLink] = useState("");
  const [invalid, mark] = useState(false);
  return (
    <section aria-labelledby="sourceHeading">
      <h1 id="sourceHeading" className="mb-5 text-2xl font-semibold sm:mb-7 sm:text-[28px]">
        例文を集める
      </h1>
      {hosted && (
        <p className="mb-4 text-sm leading-6 text-subtle">
          {phone
            ? "YouTube や動画ファイルからの作成はパソコンでご利用ください。"
            : "動画からの作成にはデスクトップアプリ、またはローカルヘルパー（pnpm mine）が必要です。"}
        </p>
      )}
      {!phone && (
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-5">
          <Button
            id="watch"
            className={source}
            aria-expanded={desktop ? undefined : expanded}
            title={desktop ? "⌘2" : undefined}
            onClick={() => (desktop ? desktop.navigate("youtube") : expand(!expanded))}
          >
            <span className={heading}>
              <YoutubeLogoIcon size={32} />
              {arrow}
            </span>
            <span className="text-xl font-semibold">YouTube</span>
            <span className="text-sm text-subtle">
              {desktop ? "動画を探す・リンクを開く" : "動画のリンクを開く"}
            </span>
          </Button>
          <Button id="chooseMovie" className={source} onClick={choose}>
            <span className={heading}>
              <FilmStripIcon size={32} />
              {arrow}
            </span>
            <span className="text-xl font-semibold">動画ファイル</span>
            <span className="text-sm text-subtle">MKV と外部字幕を開く</span>
          </Button>
        </div>
      )}
      {expanded && (
        <form
          id="youtube"
          className="mt-4 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const video = youtubeLink(link);
            if (video) open(video);
            else mark(true);
          }}
        >
          <label htmlFor="youtubeLink" className="text-sm text-subtle">
            動画全体をこのパソコンに一時保存します。
          </label>
          <div className="flex gap-2">
            <Input
              id="youtubeLink"
              autoFocus
              inputMode="url"
              autoComplete="off"
              value={link}
              aria-invalid={invalid}
              onChange={(event) => {
                setLink(event.target.value);
                mark(false);
              }}
              placeholder="YouTube のリンクを貼り付け"
            />
            <Button type="submit" variant="default" disabled={!link.trim()}>
              開く
            </Button>
          </div>
          {invalid && <p role="alert">YouTube の動画リンクを入力してください。</p>}
        </form>
      )}
      <Button
        id="writeCard"
        variant={phone ? "default" : "ghost"}
        className={phone ? "min-h-12 w-full" : "mt-3 -ml-3 px-3 text-sm text-subtle"}
        onClick={write}
      >
        <PencilSimpleIcon size={18} />
        手入力でカードを作る
      </Button>
    </section>
  );
}
