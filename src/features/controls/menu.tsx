import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  CaretLeftIcon, ArrowRightIcon, ArrowUUpLeftIcon, ArrowClockwiseIcon, ChartBarIcon, DotsThreeIcon, DeviceMobileIcon,
  PencilSimpleIcon, SignOutIcon, PlayIcon, SpeakerHighIcon, XIcon,
} from "@phosphor-icons/react";
import {
  WordPopover, DropdownMenu,
  DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from "./primitives.tsx";

interface Actions {
  stats: () => void;
  refresh: () => void;
  logout: () => void;
  shake: ((enable: boolean) => Promise<boolean>) | undefined;
  pronounce: (name: string, report: (message:string) => void) => void;
  stop: () => void;
}

function Menu({actions}: {actions:Actions}) {
  const [shake,setShake] = useState<boolean | null>(false);
  return <DropdownMenu>
    <DropdownMenuTrigger id="menu" aria-label="メニュー" className="grid size-11 place-items-center rounded-full bg-white/10 backdrop-blur-xl">
      <DotsThreeIcon size={26} weight="bold"/>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" collisionPadding={12} onCloseAutoFocus={e => e.preventDefault()}
      className="w-60 rounded-2xl border-white/10 bg-neutral-900/95 p-1.5 text-white backdrop-blur-xl duration-150 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3 [&_[role=menuitem]]:rounded-xl">
      <DropdownMenuItem id="statsButton" onSelect={actions.stats}><ChartBarIcon/>統計</DropdownMenuItem>
      <DropdownMenuItem onSelect={actions.refresh}><ArrowClockwiseIcon/>復習リストを更新</DropdownMenuItem>
      {actions.shake && <DropdownMenuItem id="shake" disabled={shake === null} onSelect={async event => {
        event.preventDefault();
        const enabled = !shake;
        setShake(await actions.shake?.(enabled) ? enabled : null);
      }}>
        <DeviceMobileIcon/>{shake === null ? "センサーを利用できません" : "振って取り消す"}
        <span className="ml-auto text-neutral-400">{shake === null ? "" : shake ? "オン" : "オフ"}</span>
      </DropdownMenuItem>}
      <DropdownMenuSeparator/>
      <DropdownMenuItem onSelect={actions.logout} className="text-red-300"><SignOutIcon/>ログアウト</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function Pitch({reading, accent}: {reading:string;accent:string}) {
  const mora = reading.match(/[ぁ-ゖァ-ヺー][ゃゅょャュョァィゥェォ]?/gu) ?? [];
  const patterns = new Set<number>();
  for (const tag of accent.split(",")) {
    const drop = tag === "h" ? 0 : tag === "a" ? 1 : tag === "o" ? mora.length
      : /^[kn]\d+$/.test(tag) ? Number(tag.slice(1)) : -1;
    if (drop >= 0 && drop <= mora.length) patterns.add(drop);
  }
  if (!patterns.size || mora.join("") !== reading) return <span>{reading}</span>;
  return <>{Array.from(patterns, drop => <span key={drop} className="flex items-center gap-2 text-lg">
    <span>{mora.map((part,i) => {
      const high = drop === 1 ? i === 0 : i > 0 && (!drop || i < drop);
      return <span key={i} className={high ? "border-t-2 border-emerald-300" : "border-b-2 border-emerald-300/50"}>{part}</span>;
    })}</span>
    <span className="rounded-md bg-emerald-300/10 px-1.5 font-sans text-xs text-emerald-200" aria-label={"アクセント型 "+drop}>{drop}</span>
  </span>)}</>;
}

function Lookup({detail,actions,container,anchor,dismiss}: {
  detail:readonly string[]; actions:Actions; container:HTMLElement; anchor:HTMLElement; dismiss:() => void;
}) {
  const [word,reading="",accent="",,clip="",base] = detail;
  const [message,report] = useState("");
  return <WordPopover anchor={anchor} container={container} close={dismiss}>
    <div className="grid min-w-0 gap-2.5 wrap-anywhere" lang="ja">
      <div className="font-serif text-2xl">{word}{base && <span className="ml-3 text-lg text-neutral-400">{base}</span>}</div>
      {reading && (accent || reading !== word) && <Pitch reading={reading} accent={accent}/>}
      {message && <span role="status" className="text-sm text-neutral-400">{message}</span>}
    </div>
    {clip && <button aria-label="発音を再生" className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10" onClick={() => actions.pronounce(clip,report)}><SpeakerHighIcon size={21}/></button>}
  </WordPopover>;
}

export function mountControls(actions:Actions) {
  function mount(id:string) {
    const node = document.getElementById(id);
    if (!node) throw new Error(id);
    return createRoot(node);
  }
  mount("controls").render(<Menu actions={actions}/>);
  mount("back").render(<CaretLeftIcon size={21} weight="bold"/>);
  mount("go").render(<ArrowRightIcon size={21} weight="bold"/>);
  mount("play").render(<PlayIcon weight="fill" className="size-full"/>);
  mount("edit").render(<PencilSimpleIcon size={21}/>);
  mount("undo").render(<ArrowUUpLeftIcon size={22} weight="bold"/>);
  for (const id of ["closeStats","exitWords"]) mount(id).render(<XIcon size={20}/>);
  const root = mount("lookup");
  let key = 0;
  let close: (() => void) | undefined;
  return (detail:readonly string[], anchor:HTMLElement) => {
    const container = document.querySelector<HTMLDialogElement>("#words[open]") ?? document.body;
    close?.();
    const observer = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting) dismiss();
    });
    const dismiss = () => {
      if (close !== dismiss) return;
      close = undefined;
      observer.disconnect();
      actions.stop();
      root.render(null);
    };
    close = dismiss;
    observer.observe(anchor);
    root.render(<Lookup dismiss={dismiss} anchor={anchor} key={++key} detail={detail} actions={actions} container={container}/>);
  };
}
