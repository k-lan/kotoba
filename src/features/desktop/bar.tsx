import { useCallback, useState } from "react";
import { Button } from "../../ui.tsx";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { LockSimpleIcon } from "@phosphor-icons/react/LockSimple";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";

type State = { visible: boolean; account: string; url: string; back: boolean; forward: boolean; loading: boolean };
type Action = "open" | "study" | "youtube" | "back" | "forward" | "reload" | "toggle" | "external";

declare global {
  interface Desktop {
    login: () => Promise<boolean>;
    onLogin: (listener: () => void) => () => void;
    navigate: (action: Action, value?: string) => void;
    listen: (update: (state: State) => void) => () => void;
  }
  interface Window {
    kotoba?: Desktop;
  }
}


export function DesktopBar() {
  const [page, update] = useState<State>();
  const [input, type] = useState<string>();
  const listen = useCallback(() => window.kotoba?.listen(state => {
    if (state.visible) {
      for (const media of document.querySelectorAll("video, audio")) {
        if (media instanceof HTMLMediaElement) media.pause();
      }
    }
    if (!state.visible || state.account) type(undefined);
    update(state);
  }), []);
  const desktop = window.kotoba;
  if (!desktop) return null;
  const { navigate } = desktop;
  return <nav id="desktop" ref={listen} aria-label="YouTube" hidden={!page?.visible}
    className="flex h-14 items-center gap-1 pr-4 pl-24 text-sm font-medium select-none"
    onKeyDown={e => e.stopPropagation()}>
    {page?.visible && <>
      <Button id="library" size="sm" title="⌘1" onClick={() => navigate("study")}>学習</Button>
      <Button variant="ghost" size="icon" className="size-9" aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon /></Button>
      <Button variant="ghost" size="icon" className="size-9" aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon /></Button>
      <Button variant="ghost" size="icon" className="size-9" aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon /></Button>
      {page.account ? <>
        <span className="mx-auto flex items-center gap-2"><LockSimpleIcon />{page.account}</span>
        <Button size="sm" onClick={() => navigate("external")} title="ブラウザのログイン状態はアプリと共有されません">
          ブラウザでYouTubeを開く<ArrowSquareOutIcon />
        </Button>
      </> : <>
        <form className="mx-auto flex h-9 min-w-0 max-w-lg flex-1 items-center gap-2 rounded-full bg-ink/10 px-4 text-subtle focus-within:ring-2 focus-within:ring-oak"
          onSubmit={e => {
            e.preventDefault();
            navigate("open", input ?? page.url);
            type(undefined);
          }}>
          <MagnifyingGlassIcon size={16} />
          <input id="youtubeSearch" className="min-w-0 flex-1 font-normal text-ink outline-none" aria-label="YouTubeを検索"
            placeholder="YouTube を検索、または動画のリンクを入力"
            value={input ?? page.url} onFocus={e => e.currentTarget.select()}
            onChange={e => type(e.target.value)} onKeyDown={e => {
              if (e.key === "Escape") { type(undefined); e.currentTarget.blur(); }
            }} />
        </form>
        {page.url && new URL(page.url).searchParams.has("v") &&
          <Button id="overlay" size="sm" disabled={page.loading} onClick={() => navigate("toggle")}>字幕とカード</Button>}
      </>}
    </>}
  </nav>;
}
