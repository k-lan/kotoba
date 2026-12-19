import { useCallback, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMeaning, splitWords, type Lookup, locate, readSubtitles, recentClip, useCards, type Annotate, type Cue, type Save, type UndoCreation } from "../features/mining/index.ts";
import { streamingSource } from "./capture.ts";
import { displayedCaption, liveCaptions } from "./captions.ts";
import { shortcut } from "./keys.ts";

type Props = {
  host: HTMLElement;
  video: HTMLVideoElement;
  player: HTMLElement;
  id: string;
  active: () => boolean;
  lookup: Lookup;
  connect: () => Promise<Annotate>;
  captions: (id: string) => Promise<Cue[]>;
  save: Save;
  undo: UndoCreation;
  toggle: () => void;
  enabled: boolean;
};

export function Overlay({ host, video, player, id, active, connect, lookup, captions, save, undo, toggle, enabled }: Props) {
  const { editor, capturing, busy, notice: cardNotice, shortcuts, report, mount, mine } = useCards(save, undo, enabled);
  const [external, attach] = useState<Cue[]>();
  const [line, show] = useState<Cue>();
  const [previous, remember] = useState<Cue>();
  const [automatic, pause] = useState(false);
  const [hidden, hide] = useState(false);
  const [secondary, translate] = useState(false);
  const [translation, display] = useState("");
  const [browser, browse] = useState(false);
  const meaning = useMeaning<Cue>(lookup);
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(liveCaptions());
  const words = useQuery({ queryKey: ["words"], queryFn: connect, enabled, staleTime: Infinity, gcTime: 0 });
  const subs = useQuery({
    queryKey: ["captions", id], queryFn: () => captions(id), enabled: enabled && !external,
    staleTime: Infinity, gcTime: 0,
  });
  const lines = external ?? subs.data;
  const follow = useCallback(() => {
    if (!enabled || editor || capturing) return;
    let index = -1;
    let pinned = false;
    function reset() {
      live.current.reset();
      show(undefined);
      remember(undefined);
      index = -1;
      pinned = false;
    }
    function update() {
      if (!active() || video.seeking) return;
      if (pinned && video.paused) return;
      pinned = false;
      const now = video.currentTime;
      if (secondary && lines?.length) display(displayedCaption(player));
      if (lines?.length) {
        const { current, previous } = locate(lines, now);
        if (automatic && index >= 0 && index !== current && !video.paused) {
          video.pause();
          pinned = true;
          show(lines[index]);
          index = -1;
          return;
        }
        index = current;
        show(lines[current]);
        remember(lines[previous]);
      } else {
        const result = live.current.update(displayedCaption(player), now);
        if (automatic && result.finished && !video.paused) {
          video.pause();
          pinned = true;
          show(result.previous);
          return;
        }
        show(result.current);
        remember(result.previous);
      }
    }
    reset();
    update();
    const timer = window.setInterval(update, 80);
    video.addEventListener("seeking", reset);
    video.addEventListener("play", meaning.clear);
    return () => {
      clearInterval(timer);
      video.removeEventListener("seeking", reset);
      video.removeEventListener("play", meaning.clear);
    };
  }, [enabled, lines, video, player, active, automatic, secondary, !!editor, capturing]);

  async function select(cue?: Cue, target = "", preview = false) {
    if (!active() || !Number.isFinite(video.duration) || !video.duration || busy || editor) return;
    meaning.clear();
    const resume = !video.paused && !preview && !!cue?.text;
    video.pause();
    const time = video.currentTime;
    const selected = cue ?? recentClip(time, video.duration);
    const end = !lines?.length && cue && cue === line ? Math.max(selected.end, time + 0.5) : selected.end;
    const following = lines?.slice(locate(lines, selected.start).next) ?? [];
    await mine({
      source: streamingSource(video, id, active), cue: { ...selected, end }, following, time,
      target: /[\p{L}\p{N}]/u.test(target) ? target : "",
    }, preview);
    if (resume && active()) void video.play().catch(() => {});
  }

  function jump(cue?: Cue) {
    if (!cue || busy) return;
    meaning.clear();
    video.currentTime = cue.start + 0.01;
    void video.play().catch(() => {});
  }

  function controls() {
    function key(event: KeyboardEvent) {
      if (!enabled || !active() || !event.isTrusted || editor) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable],[role=textbox]")) return;
      const action = shortcut(event);
      if (!action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (busy || event.repeat) return;
      const target = meaning.picked?.cue === line ? meaning.picked?.text ?? "" : "";
      switch (action) {
        case "save": void select(line, target); break;
        case "edit": void select(line, target, true); break;
        case "secondary": translate(!secondary); break;
        case "hide": meaning.clear(); hide(!hidden); break;
        case "previous": jump(previous); break;
        case "replay": jump(line ?? previous); break;
        case "next": if (lines) jump(lines[locate(lines, line?.start ?? video.currentTime).next]); break;
        case "browser": browse(!browser); break;
        case "copy": if (line) void navigator.clipboard.writeText(line.text).catch(() => report("コピーできません。"));
      }
    }
    window.addEventListener("keydown", key, true);
    host.toggleAttribute("data-enabled", enabled);
    host.toggleAttribute("data-caption", enabled && (hidden || !!line || !!lines?.length));
    return () => {
      window.removeEventListener("keydown", key, true);
      host.removeAttribute("data-caption");
    };
  }

  async function subtitles(input: HTMLInputElement) {
    const chosen = input.files?.[0];
    input.value = "";
    if (!chosen) return;
    try {
      attach(await readSubtitles(chosen));
      report("");
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  }

  const parts = line && (words.data ?? splitWords)(line.text);
  const notice = cardNotice || words.error?.message ||
    (!line && !lines?.length && (subs.isFetching ? "日本語字幕を取得中…" : "YouTubeで字幕をオンにするか、字幕を追加してください。"));
  return <div ref={controls} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onKeyUp={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
    <span hidden ref={mount} />
    <span hidden ref={shortcuts} />
    <span hidden ref={follow} />
    <div id="tools">
      {enabled ? <>
        <button title="Q" disabled={busy} onClick={() => void select(line)}>{line ? "＋ カード" : "直前の5秒"}</button>
        <button title="E" disabled={busy} onClick={() => void select(line, "", true)}>編集</button>
        <button title="G" aria-pressed={browser} onClick={() => browse(!browser)}>字幕一覧</button>
        <button aria-pressed={automatic} onClick={() => pause(!automatic)}>自動停止</button>
        <input type="file" ref={file} hidden accept=".srt,.vtt,.ass,.ssa" onChange={e => void subtitles(e.currentTarget)} />
        <button onClick={() => external ? attach(undefined) : file.current?.click()}>{external ? "字幕を外す" : "字幕を追加"}</button>
        <button aria-label="終了" onClick={toggle}>×</button>
      </> : <button onClick={toggle}>字幕とカード</button>}
    </div>
    {enabled && notice && <div id="notice" role="status" onClick={() => report("")}>{notice}</div>}
    {enabled && browser && <div id="browser">
      {!lines?.length && <p>{subs.error?.message ?? "字幕一覧には時間付きの字幕が必要です。"}</p>}
      {lines?.map((cue, index) => <div key={index} aria-current={cue === line}
        ref={cue === line ? row => { if (row && !row.parentElement?.matches(":hover")) row.parentElement?.scrollTo(0, row.offsetTop - 60); } : undefined}>
        <button onClick={() => jump(cue)}>{cue.text}</button>
        <button title="保存" disabled={busy} onClick={() => void select(cue)}>＋</button>
      </div>)}
    </div>}
    {enabled && line && !hidden && !editor && !capturing && <div id="line">
      <span data-caption-text="" onClick={e => {
        if (e.target instanceof HTMLElement) meaning.inspect(line, e.target.closest<HTMLElement>("[data-term]") ?? e.currentTarget, video);
      }}>
        {parts?.map((part, i) => <span key={i} data-term="">
          {part.unknown ? <u>{part.text}</u> : part.text}
        </span>)}
      </span>
      {secondary && !!lines?.length && translation && translation !== line.text && <small>{translation}</small>}
    </div>}
    {enabled && line && meaning.picked?.cue === line && meaning.popup}
    {editor}
  </div>;
}
