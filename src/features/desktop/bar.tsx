import { useCallback, useRef, useState } from "react";
import { Button, pauseMedia } from "../../ui.tsx";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { LockSimpleIcon } from "@phosphor-icons/react/LockSimple";
import { SubtitlesIcon } from "@phosphor-icons/react/Subtitles";

type Progress = { site?: "youtube" | "netflix"; id: string; title: string; time: number };
type State = { progress?: Progress; visible: boolean; account: string; url: string; back: boolean; forward: boolean; loading: boolean };
type Action = "open" | "study" | "show" | "youtube" | "netflix" | "resume" | "back" | "forward" | "reload" | "toggle" | "external";

type Update = "none" | "available" | "preparing" | "ready" | "failed";

declare global {
  interface Desktop {
    login: () => Promise<boolean>;
    onLogin: (listener: () => void) => () => void;
    netflix?: boolean;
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
  const listen = useCallback(() => window.kotoba?.listen(state => {
    if (state.visible) pauseMedia();
    if (state.visible && !visible.current) opened();
    visible.current = state.visible;
    update(state);
  }), [opened]);
  return {
    page: page?.visible ? page : undefined,
    marker: window.kotoba && <div id="desktop" ref={listen} hidden={!page?.visible} />,
    progress: page?.progress,
    open(link?: string) {
      window.kotoba?.navigate(link ? "open" : "show", link);
    },
    visit(site: "youtube" | "netflix") {
      window.kotoba?.navigate(site);
    },
    resume() {
      window.kotoba?.navigate("resume");
    },
    leave() {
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

export function YoutubeTools({ page }: { page: State }) {
  const navigate = window.kotoba?.navigate;
  if (!navigate) return null;
  const { hostname, pathname, searchParams } = new URL(page.url || "https://www.youtube.com");
  const netflix = hostname === "www.netflix.com";
  const video = netflix ? pathname.startsWith("/watch/") : searchParams.has("v");
  return <div role="group" aria-label={netflix ? "Netflix" : "YouTube"} className="flex h-11 items-center gap-1">
    <Button variant="ghost" size="icon" className="size-9" aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon size={18} /></Button>
    <Button variant="ghost" size="icon" className="size-9" aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon size={18} /></Button>
    <Button variant="ghost" size="icon" className="size-9" aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon size={18} /></Button>
    {video && <Button id="overlay" variant="ghost" size="icon" className="size-9" aria-label="字幕とカード" title="字幕とカード"
      disabled={page.loading} onClick={() => navigate("toggle")}><SubtitlesIcon size={18} /></Button>}
    {page.account && <Button size="sm" className="max-lg:size-9 max-lg:min-h-0 max-lg:px-0" onClick={() => navigate("external")} title="ブラウザで開く。ログイン状態はアプリと共有されません">
      <span className="max-lg:sr-only">ブラウザで開く</span><ArrowSquareOutIcon size={18} />
    </Button>}
  </div>;
}
