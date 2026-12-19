import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUUpLeftIcon, ArrowClockwiseIcon, ChartBarIcon, DotsThreeIcon, DeviceMobileIcon,
  SignOutIcon, PlayIcon, SpeakerHighIcon, UploadSimpleIcon, XIcon, ArrowLeftIcon, ArrowRightIcon,
} from "@phosphor-icons/react";
import {
  Dialog, DialogContent, DialogDescription, DialogTitle, DropdownMenu,
  DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from "./primitives.tsx";

interface Actions {
  stats: () => void;
  refresh: () => void;
  importNotes: () => void;
  logout: () => void;
  shake: ((enable: boolean) => Promise<boolean>) | undefined;
  pronounce: (name: string, text: string, report: (message:string) => void) => void;
  stop: () => void;
}

function Menu({actions}: {actions:Actions}) {
  const [shake,setShake] = useState<boolean | null>(false);
  const hosted = document.documentElement.dataset["study"] === "cloud";
  return <DropdownMenu>
    <DropdownMenuTrigger id="menu" aria-label="Menu" className="grid size-11 place-items-center rounded-full bg-white/10 backdrop-blur-xl">
      <DotsThreeIcon size={26} weight="bold"/>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" collisionPadding={12} onCloseAutoFocus={e => e.preventDefault()}
      className="w-60 rounded-2xl border-white/10 bg-neutral-900/95 p-1.5 text-white backdrop-blur-xl duration-150 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3 [&_[role=menuitem]]:rounded-xl">
      <DropdownMenuItem id="statsButton" onSelect={actions.stats}><ChartBarIcon/>Statistics</DropdownMenuItem>
      <DropdownMenuItem onSelect={actions.refresh}><ArrowClockwiseIcon/>Refresh queue</DropdownMenuItem>
      {actions.shake && <DropdownMenuItem id="shake" disabled={shake === null} onSelect={async event => {
        event.preventDefault();
        const enabled = !shake;
        setShake(await actions.shake?.(enabled) ? enabled : null);
      }}>
        <DeviceMobileIcon/>{shake === null ? "Motion unavailable" : "Shake to undo"}
        <span className="ml-auto text-neutral-400">{shake === null ? "" : shake ? "On" : "Off"}</span>
      </DropdownMenuItem>}
      <DropdownMenuSeparator/>
      {hosted ? <DropdownMenuItem onSelect={actions.logout} className="text-red-300"><SignOutIcon/>Sign out</DropdownMenuItem>
        : <DropdownMenuItem onSelect={actions.importNotes}><UploadSimpleIcon/>Import</DropdownMenuItem>}
      <p className="px-2 py-2 text-xs leading-relaxed text-neutral-400">Tap the center to reveal. Left grades Again, right grades Good. Space reveals or grades Good. R replays. ⌘Z undoes.</p>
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
    <span className="rounded-md bg-emerald-300/10 px-1.5 font-sans text-xs text-emerald-200" aria-label={"Pitch accent "+drop}>{drop}</span>
  </span>)}</>;
}

function Lookup({detail,actions,container}: {detail:readonly string[];actions:Actions;container:HTMLElement}) {
  const [word,reading="",accent="",gloss,clip="",base] = detail;
  const [message,report] = useState("");
  const [open,setOpen] = useState(true);
  return <Dialog open={open} onOpenChange={value => { if (!value) actions.stop(); setOpen(value); }}>
    <DialogContent container={container} className="max-h-[75dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-3xl border-white/10 bg-neutral-900/95 text-white backdrop-blur-xl duration-150 sm:max-w-sm">
      <DialogTitle className="pr-9 font-serif text-3xl wrap-anywhere" lang="ja">{word}</DialogTitle>
      <div className="flex items-center gap-3">
        <div className="grid gap-3" lang="ja">{base && <span>{base}</span>}<Pitch reading={reading} accent={accent}/></div>
        {(clip || reading) && <button aria-label="Play pronunciation" className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10" onClick={() => actions.pronounce(clip,reading,report)}><SpeakerHighIcon size={21}/></button>}
      </div>
      <DialogDescription className="text-base leading-relaxed text-neutral-200">{gloss || "No dictionary match"}</DialogDescription>
      {message && <p role="status" className="text-sm text-neutral-400">{message}</p>}
      <p className="text-xs text-neutral-400">{clip ? "Word recording" : reading ? "Device voice" : ""}</p>
      <a className="text-[11px] text-neutral-500" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">Adapted from JMdict · EDRDG · CC BY-SA 3.0</a>
    </DialogContent>
  </Dialog>;
}

export function mountControls(actions:Actions) {
  function mount(id:string) {
    const node = document.getElementById(id);
    if (!node) throw new Error(id);
    return createRoot(node);
  }
  mount("controls").render(<Menu actions={actions}/>);
  mount("play").render(<PlayIcon weight="fill" className="size-full"/>);
  mount("undo").render(<ArrowUUpLeftIcon size={22} weight="bold"/>);
  mount("back").render(<ArrowLeftIcon size={22}/>);
  mount("next").render(<ArrowRightIcon size={22}/>);
  for (const id of ["close","closeStats","exitWords"]) mount(id).render(<XIcon size={20}/>);
  const root = mount("lookup");
  let key = 0;
  return (detail:readonly string[]) => {
    const container = document.querySelector<HTMLDialogElement>("#words[open]") ?? document.body;
    root.render(<Lookup key={++key} detail={detail} actions={actions} container={container}/>);
  };
}
