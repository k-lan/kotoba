import { useCallback, useState } from "react";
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

const icon = "grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/15 disabled:pointer-events-none";
const action = "flex h-9 shrink-0 items-center gap-2 rounded-full bg-white/10 px-4 hover:bg-white/20";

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
      <button id="library" className={action} title="⌘1" onClick={() => navigate("study")}>学習</button>
      <button className={icon} aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon /></button>
      <button className={icon} aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon /></button>
      <button className={icon} aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon /></button>
      {page.account ? <>
        <span className="mx-auto flex items-center gap-2"><LockSimpleIcon />{page.account}</span>
        <button className={action} onClick={() => navigate("external")} title="ブラウザのログイン状態はアプリと共有されません">
          ブラウザでYouTubeを開く<ArrowSquareOutIcon />
        </button>
      </> : <>
        <form className="mx-auto flex h-9 min-w-0 max-w-lg flex-1 items-center gap-2 rounded-full bg-white/10 px-4 text-neutral-400 focus-within:ring-2 focus-within:ring-emerald-200"
          onSubmit={e => {
            e.preventDefault();
            navigate("open", input ?? page.url);
            type(undefined);
          }}>
          <MagnifyingGlassIcon size={16} />
          <input id="youtubeSearch" className="min-w-0 flex-1 font-normal text-white outline-none" aria-label="YouTubeを検索"
            placeholder="YouTube を検索、または動画のリンクを入力"
            value={input ?? page.url} onFocus={e => e.currentTarget.select()}
            onChange={e => type(e.target.value)} onKeyDown={e => {
              if (e.key === "Escape") { type(undefined); e.currentTarget.blur(); }
            }} />
        </form>
        {page.url && new URL(page.url).searchParams.has("v") &&
          <button id="overlay" className={action} disabled={page.loading} onClick={() => navigate("toggle")}>字幕とカード</button>}
      </>}
    </>}
  </nav>;
}
