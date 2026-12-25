import { useState, type ComponentProps, type ReactNode } from "react";
import { clock, levelNames, percent, type Understanding } from "../../contracts.ts";
import { groupCue, groupLimit, markLine, type Annotate, type Cue, type Group } from "./model.ts";

type Parts = ReturnType<Annotate>;
type Line = Cue & { parts: Parts };

function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    return;
  }
}

export function useSubtitleSettings(clear: () => void) {
  const [visible, setVisible] = useState(() => stored("kotoba-subtitles") !== "off");
  const [colour, setColour] = useState(() => stored("kotoba-unknown") !== "off");
  return {
    visible,
    colour,
    show(next: boolean) {
      clear();
      store("kotoba-subtitles", next);
      setVisible(next);
    },
    paint(next: boolean) {
      store("kotoba-unknown", next);
      setColour(next);
    },
  };
}

export function useGroup(report: (text: string) => void, start: () => void) {
  const [group, setGroup] = useState<Group>();
  return {
    group,
    ungroup: () => setGroup(undefined),
    mark(index: number) {
      const result = markLine(group, index);
      if (result.capped) return report("まとめられるのは" + groupLimit + "行までです。");
      setGroup(result.group);
      if (result.group && !group) start();
    },
    take(lines: Cue[], index?: number) {
      if (!group || (index !== undefined && (index < group.from || index > group.to))) return;
      const cue = groupCue(lines, group);
      if (!cue) return;
      setGroup(undefined);
      return { cue, following: lines.slice(group.to + 1), texts: lines.slice(group.from, group.to + 1).map(line => line.text) };
    },
  };
}

export function Understood({ share, level, fresh }: Understanding) {
  return (
    <p id="understood" title="知っている単語の割合です。聞き取りやすさは含みません。">
      理解 <strong>{percent(share)}</strong>・{levelNames[level]}・新しい語 {fresh.length}
    </p>
  );
}

function words(parts: Parts, colour: boolean) {
  return parts.map((part, i) => (
    <span key={i} data-term={part.lemma ?? ""} data-unknown={colour && part.unknown ? part.rare ? "rare" : "" : undefined}>
      {part.text}
    </span>
  ));
}

function pick(event: { target: EventTarget; currentTarget: HTMLElement }) {
  if (!(event.target instanceof HTMLElement)) return;
  return event.target.closest<HTMLElement>("[data-term]") ?? event.currentTarget;
}

export function SubtitleLine({ parts, colour, inspect }: {
  parts: Parts;
  colour: boolean;
  inspect: (anchor: HTMLElement) => void;
}) {
  return (
    <div className="subtitle-line">
      <span data-caption-text="" onClick={event => {
        const anchor = pick(event);
        if (anchor) inspect(anchor);
      }}>
        {words(parts, colour)}
      </span>
    </div>
  );
}

export type SubtitleOption = { id: string; label: string; note?: string; disabled?: boolean };

export function SubtitlePanel({ options, value, choose, settings, paintable, close, children }: {
  options: SubtitleOption[];
  value: string;
  choose: (id: string) => void;
  settings: ReturnType<typeof useSubtitleSettings>;
  paintable: boolean;
  close: () => void;
  children?: ReactNode;
}) {
  function dismiss(node: HTMLDivElement) {
    const root = node.getRootNode();
    function outside(event: Event) {
      const path = event.composedPath();
      if (path.includes(node) || path.some(item => item instanceof Element && item.matches("[data-panel-trigger]"))) return;
      close();
    }
    function beyond(event: Event) {
      if (root instanceof ShadowRoot && !event.composedPath().includes(root.host)) close();
    }
    root.addEventListener("pointerdown", outside);
    window.addEventListener("pointerdown", beyond);
    return () => {
      root.removeEventListener("pointerdown", outside);
      window.removeEventListener("pointerdown", beyond);
    };
  }
  return (
    <div className="subtitle-panel" role="dialog" aria-label="字幕" ref={dismiss}>
      <div className="panel-body scroll-fade">
      <div role="group" aria-label="字幕">
        <span className="panel-heading">字幕</span>
        {options.map(option => (
          <button key={option.id} type="button" className="panel-option" aria-pressed={option.id === value}
            disabled={option.disabled} onClick={() => choose(option.id)}>
            <span>{option.label}</span>
            {option.note && <small>{option.note}</small>}
          </button>
        ))}
      </div>
      <div>
        <PanelSwitch label="表示" on={settings.visible} change={settings.show} />
        <PanelSwitch label="未習得に色" on={paintable && settings.colour} change={settings.paint} disabled={!paintable} />
      </div>
      {children && <div>{children}</div>}
      </div>
    </div>
  );
}

export function PanelSwitch({ label, on, change, disabled }: {
  label: string;
  on: boolean;
  change: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" className="panel-row" aria-checked={on} disabled={disabled}
      onClick={() => change(!on)}>
      <span>{label}</span>
      <span className="panel-switch" />
    </button>
  );
}

export function PanelValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="panel-row">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function focusedLine(container: HTMLElement) {
  const root = container.getRootNode();
  const active = root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null;
  const row = active?.closest<HTMLElement>("[data-line]");
  if (!row || !(active?.matches(":focus-visible") || row.parentElement?.matches(":hover"))) return;
  const index = Number(row.dataset["line"]);
  return Number.isInteger(index) ? index : undefined;
}

function scroll(row: HTMLDivElement | null) {
  const list = row?.parentElement;
  if (row && list && !list.matches(":hover")) list.scrollTop = row.offsetTop - list.clientHeight / 3;
}

export function Transcript({ lines, current, group, colour, busy, empty, jump, inspect, mark, add }: {
  lines: Line[];
  current: number;
  group: Group | undefined;
  colour: boolean;
  busy: boolean;
  empty: string;
  jump: (index: number) => void;
  inspect: (index: number, anchor: HTMLElement) => void;
  mark: (index: number) => void;
  add: (index: number, preview: boolean) => void;
}) {
  const [search, filter] = useState("");
  const term = search.trim().toLowerCase();
  const found = !term || lines.some(line => line.text.toLowerCase().includes(term));
  return (
    <div className="transcript">
      <input type="search" aria-label="字幕を検索" placeholder="字幕を検索" value={search}
        onChange={event => filter(event.target.value)} />
      <div className="transcript-lines scroll-fade">
        {lines.map((line, i) => line.text.toLowerCase().includes(term) && (
          <div key={i} data-line={i} aria-current={i === current}
            data-grouped={group && i >= group.from && i <= group.to ? "" : undefined}
            ref={i === current && !term ? scroll : undefined}>
            <button type="button" onClick={event => {
              if (event.shiftKey) return mark(i);
              if (!(event.target instanceof HTMLElement)) return;
              const word = event.target.closest<HTMLElement>("[data-term]");
              if (word || event.target.closest("[data-caption-text]")) inspect(i, word ?? event.target);
              else jump(i);
            }}>
              <time>{clock(line.start)}</time>
              <span data-caption-text="">{words(line.parts, colour)}</span>
            </button>
            <IconButton icon="add" label={clock(line.start) + " のカードを作成"} disabled={busy}
              onClick={event => add(i, event.shiftKey)} />
          </div>
        ))}
      </div>
      {!lines.length && empty && <p role="status">{empty}</p>}
      {!found && <p role="status">一致する字幕はありません。</p>}
    </div>
  );
}

const paths = {
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M8 5v14M16 5v14",
  previous: "M17 6l-8 6 8 6zM7 6v12",
  next: "M7 6l8 6-8 6zM17 6v12",
  replay: "M5 12a7 7 0 1 0 2.2-5.1M5 5v4h4",
  add: "M12 5v14M5 12h14",
  edit: "M5 19l1-4L16 5l3 3L9 18z",
  list: "M5 7h14M5 12h14M5 17h9",
  captions: "M3 6h18v12H3zM7 11h3M13 11h4M7 14.5h6M16 14.5h1",
  dictionary: "M12 7c-2-1.6-4.6-2-8-2v13c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V5c-3.4 0-6 .4-8 2zM12 7v13",
  back: "M14.5 6l-6 6 6 6",
  close: "M6 6l12 12M18 6L6 18",
  minimize: "M6 12h12",
  fullscreen: "M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

export function IconButton({ icon, label, ...props }: ComponentProps<"button"> & { icon: keyof typeof paths; label: string }) {
  return <button type="button" aria-label={label} {...props}><Icon name={icon} /></button>;
}

export const mineLabel = (group: Group | undefined, line: boolean) =>
  group ? "選択した行のカードを作成" : line ? "カードを作成" : "直前の5秒からカードを作成";
