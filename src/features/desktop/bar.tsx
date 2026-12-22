import { useCallback, useRef, useState } from "react";
import { Button, pauseMedia } from "../../ui.tsx";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { LockSimpleIcon } from "@phosphor-icons/react/LockSimple";
import { SubtitlesIcon } from "@phosphor-icons/react/Subtitles";

type State = { visible: boolean; account: string; url: string; back: boolean; forward: boolean; loading: boolean };
type Action = "open" | "study" | "youtube" | "back" | "forward" | "reload" | "toggle" | "external";

type Update = "none" | "available" | "preparing" | "ready" | "failed";

declare global {
  interface Desktop {
    login: () => Promise<boolean>;
    onLogin: (listener: () => void) => () => void;
    navigate: (action: Action, value?: string) => void;
    listen: (update: (state: State) => void) => () => void;
    updates?: { prepare: () => void; restart: () => void; listen: (update: (state: Update) => void) => () => void };
  }
  interface Window {
    kotoba?: Desktop;
  }
}

export function useYoutube(opened: () => void) {
  const [page, update] = useState<State>();
  const visible = useRef(false);
  const watching = useRef(false);
  const listen = useCallback(() => window.kotoba?.listen(state => {
    if (state.visible) pauseMedia();
    if (state.visible && !visible.current) {
      watching.current = true;
      opened();
    }
    visible.current = state.visible;
    update(state);
  }), [opened]);
  return {
    page: page?.visible ? page : undefined,
    marker: window.kotoba && <div id="desktop" ref={listen} hidden={!page?.visible} />,
    visit(to: string) {
      window.kotoba?.navigate(to === "/mine" && watching.current ? "youtube" : "study");
    },
    resume() {
      window.kotoba?.navigate("youtube");
    },
    leave() {
      watching.current = false;
      window.kotoba?.navigate("study");
    },
  };
}

export function YoutubeAccount({ page }: { page: State }) {
  return <span className="flex h-11 min-w-0 items-center justify-center gap-2 text-sm text-subtle">
    <LockSimpleIcon className="shrink-0" />
    <span className="truncate">{new URL(page.account).host}</span>
  </span>;
}

const compact = "max-lg:size-9 max-lg:min-h-0 max-lg:px-0";

export function YoutubeTools({ page, leave }: { page: State; leave: () => void }) {
  const navigate = window.kotoba?.navigate;
  if (!navigate) return null;
  const video = page.url && new URL(page.url).searchParams.has("v");
  return <div role="group" aria-label="YouTube" className="flex h-11 items-center gap-1">
    <Button variant="ghost" size="icon" className="size-9" aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon size={18} /></Button>
    <Button variant="ghost" size="icon" className="size-9" aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon size={18} /></Button>
    <Button variant="ghost" size="icon" className="size-9" aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon size={18} /></Button>
    {video && <Button id="overlay" variant="ghost" size="icon" className="size-9" aria-label="字幕とカード" title="字幕とカード"
      disabled={page.loading} onClick={() => navigate("toggle")}><SubtitlesIcon size={18} /></Button>}
    {page.account && <Button size="sm" className={compact} onClick={() => navigate("external")} title="ブラウザで開く。ログイン状態はアプリと共有されません">
      <span className="max-lg:sr-only">ブラウザで開く</span><ArrowSquareOutIcon size={18} />
    </Button>}
    <Button id="movies" size="sm" className={"ml-1 " + compact} title="YouTube を閉じて動画ファイルを開く" onClick={leave}>
      <FilmStripIcon size={18} className="lg:hidden" />
      <span className="max-lg:sr-only">動画ファイル</span>
    </Button>
  </div>;
}
