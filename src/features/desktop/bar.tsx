import { useCallback, useState } from "react";
import { Button, pauseMedia } from "../../ui.tsx";
import { destinations, destinationStyle } from "../controls/index.ts";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { LockSimpleIcon } from "@phosphor-icons/react/LockSimple";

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

export function DesktopBar({ go }: { go: (to: string) => void }) {
  const [page, update] = useState<State>();
  const listen = useCallback(() => window.kotoba?.listen(state => {
    if (state.visible) pauseMedia();
    update(state);
  }), []);
  const desktop = window.kotoba;
  if (!desktop) return null;
  const { navigate } = desktop;
  return <nav id="desktop" ref={listen} aria-label="YouTube" hidden={!page?.visible}
    className="flex items-center gap-3 pt-3 pr-6 pb-3 pl-23 select-none"
    onKeyDown={e => e.stopPropagation()}>
    {page?.visible && <>
      <div className="flex h-11 items-center gap-1">
        {destinations.map(({ to, label, id }) => (
          <button key={to} type="button" className={destinationStyle} aria-current={id === "mine" ? "page" : undefined}
            onClick={() => {
              go(to);
              navigate("study");
            }}>
            {label}
          </button>
        ))}
      </div>
      <span className="mx-auto flex min-w-0 items-center gap-2 text-sm text-subtle">
        {page.account && <><LockSimpleIcon className="shrink-0" /><span className="truncate">{new URL(page.account).host}</span></>}
      </span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="戻る" disabled={!page.back} onClick={() => navigate("back")}><CaretLeftIcon size={18} /></Button>
        <Button variant="ghost" size="icon" aria-label="進む" disabled={!page.forward} onClick={() => navigate("forward")}><CaretRightIcon size={18} /></Button>
        <Button variant="ghost" size="icon" aria-label="更新" onClick={() => navigate("reload")}><ArrowClockwiseIcon size={18} /></Button>
        {page.account && <Button size="sm" onClick={() => navigate("external")} title="ブラウザのログイン状態はアプリと共有されません">
          ブラウザで開く<ArrowSquareOutIcon />
        </Button>}
        {page.url && new URL(page.url).searchParams.has("v") &&
          <Button id="overlay" size="sm" disabled={page.loading} onClick={() => navigate("toggle")}>字幕とカード</Button>}
      </div>
    </>}
  </nav>;
}
