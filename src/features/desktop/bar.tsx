import { useCallback, useState } from "react";
import { ArrowClockwiseIcon, CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, YoutubeLogoIcon } from "@phosphor-icons/react";

type State = { visible: boolean; url: string; back: boolean; forward: boolean; loading: boolean };
type Action = "open" | "study" | "youtube" | "back" | "forward" | "reload" | "toggle";

declare global {
  interface Desktop {
    navigate: (action: Action, value?: string) => void;
    listen: (update: (state: State) => void) => () => void;
  }
  interface Window {
    kotoba?: Desktop;
  }
}

export function DesktopBar() {
  const [page, update] = useState<State>({ visible: false, url: "", back: false, forward: false, loading: false });
  const [input, type] = useState<string>();
  const listen = useCallback(() => window.kotoba?.listen(state => {
    if (state.visible) {
      for (const media of document.querySelectorAll("video, audio")) {
        if (media instanceof HTMLMediaElement) media.pause();
      }
    }
    update(state);
  }), []);
  const desktop = window.kotoba;
  if (!desktop) return null;
  const { navigate } = desktop;
  return <nav id="desktop" ref={listen} aria-label="Kotoba">
    <strong>Kotoba</strong>
    <button id="library" title="⌘1" aria-pressed={!page.visible} onClick={() => navigate("study")}>学習</button>
    <button id="watch" title="⌘2" aria-pressed={page.visible} onClick={() => navigate("youtube")}>
      <YoutubeLogoIcon weight="fill" size={18} />YouTube
    </button>
    {page.visible && <>
      <button aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon /></button>
      <button aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon /></button>
      <button aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon /></button>
    </>}
    <form onSubmit={e => {
      e.preventDefault();
      navigate("open", input ?? page.url);
      type(undefined);
    }}>
      <MagnifyingGlassIcon size={16} />
      <input id="youtubeSearch" aria-label="YouTubeを検索" placeholder="YouTube を検索、または動画のリンクを入力"
        value={input ?? (page.visible ? page.url : "")} onFocus={e => e.currentTarget.select()}
        onChange={e => type(e.target.value)} onKeyDown={e => {
          if (e.key === "Escape") { type(undefined); e.currentTarget.blur(); }
        }} />
    </form>
    {page.visible ? <button id="overlay" disabled={page.loading} onClick={() => navigate("toggle")}>字幕とカード</button>
      : <span>このMacに保存</span>}
  </nav>;
}
