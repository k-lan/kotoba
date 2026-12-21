import type { MarkWord } from "../contracts.ts";
import { useWindowKey } from "../ui.tsx";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMeaning, splitWords, type Lookup, locate, readSubtitles, recentClip, useCards, type Annotate, type Cue, type Save, type UndoCreation } from "../features/mining/index.ts";
import { streamingSource } from "./capture.ts";
import { displayedCaption, liveCaptions } from "./captions.ts";
import type { Command, Panel } from "./menu.ts";
import { shortcut } from "./keys.ts";
import type { Reply, SubtitleAction } from "./bridge.ts";

type Props = {
  host: HTMLElement;
  video: HTMLVideoElement;
  player: HTMLElement;
  id: string;
  active: () => boolean;
  lookup: Lookup;
  markWord: MarkWord;
  connect: () => Promise<Annotate>;
  captions: (id: string) => Promise<Cue[]>;
  generate: (action: SubtitleAction) => Promise<Reply>;
  save: Save;
  undo: UndoCreation;
  panel: Panel;
  command: (action: Command) => void;
};

export function Overlay({ host, video, player, id, active, connect, lookup, markWord, captions, generate, save, undo, panel, command }: Props) {
  const open = panel.menu === "open";
  const { editor, capturing, busy, notice: cardNotice, report, mine } = useCards(save, undo);
  const [external, attach] = useState<Cue[]>();
  const [generated, setGenerated] = useState<Cue[]>();
  const [generating, setGenerating] = useState(false);
  const [localGrouping, setLocalGrouping] = useState(false);
  const stage = useQuery({
    queryKey: ["generation", id], enabled: generating && open, gcTime: 0, refetchInterval: 1000, retry: false,
    queryFn: async () => {
      const reply = await generate("status");
      return "stage" in reply ? reply.stage : "";
    },
  });
  const [line, show] = useState<Cue>();
  const [previous, remember] = useState<Cue>();
  const [automatic, pause] = useState(false);
  const [hidden, hide] = useState(false);
  const [secondary, translate] = useState(false);
  const [translation, display] = useState("");
  const meaning = useMeaning<Cue>(lookup, markWord);
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(liveCaptions());
  const words = useQuery({ queryKey: ["words"], queryFn: connect, staleTime: Infinity, gcTime: 0 });
  const subs = useQuery({
    queryKey: ["captions", id], queryFn: () => captions(id), enabled: !external,
    staleTime: Infinity, gcTime: 0,
  });
  const lines = generated ?? external ?? subs.data;
  async function changeGenerated(action?: "refresh" | "load") {
    if (generating) {
      await generate("cancel").catch(() => report("中止できませんでした。"));
      return;
    }
    if (generated && !action) {
      setGenerated(undefined);
      meaning.clear();
      return;
    }
    if (!active() || video.mediaKeys || !Number.isFinite(video.duration) || !video.duration)
      return report("この動画の字幕は生成できません。");
    setGenerating(true);
    try {
      const reply = await generate(action ?? "load");
      if (!("cues" in reply)) throw new Error("字幕を取得できません。");
      meaning.clear();
      setGenerated(reply.cues);
      setLocalGrouping(!!reply.localGrouping);
      report(reply.localGrouping ? "Qwen を利用できないため、この Mac で文を区切りました。" : "");
    } catch (error) {
      report(error instanceof Error ? error.message : "字幕を取得できません。");
    } finally {
      setGenerating(false);
    }
  }
  const paused = !!editor || capturing;
  const clearMeaning = useEffectEvent(meaning.clear);
  useEffect(function followCaptions() {
    if (paused) return;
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
    const clear = () => clearMeaning();
    video.addEventListener("play", clear);
    return () => {
      clearInterval(timer);
      video.removeEventListener("seeking", reset);
      video.removeEventListener("play", clear);
    };
  }, [lines, video, player, active, automatic, secondary, paused]);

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

  const workspace = useRef<HTMLDivElement>(null);
  useWindowKey(event => {
    const container = workspace.current;
    if (!container) return;
    if (!active() || !event.isTrusted || editor) return;
    if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable],[role=textbox]")) return;
    if (!busy && meaning.shortcut(event, container)) return;
    const action = shortcut(event);
    if (!action || (action === "copy" && !line)) return;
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
      case "menu": command("toggle"); break;
      case "browser": command("transcript"); break;
      case "copy": if (line) void navigator.clipboard.writeText(line.text).catch(() => report("コピーできません。"));
    }
  }, true);
  const hideNativeCaptions = hidden || !!line || !!lines?.length;
  useEffect(function syncNativeCaptions() {
    host.toggleAttribute("data-caption", hideNativeCaptions);
    return () => host.removeAttribute("data-caption");
  }, [host, hideNativeCaptions]);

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
  const hint = words.error?.message ||
    (!line && !lines?.length && (subs.isFetching ? "日本語字幕を取得中…" : "YouTubeで字幕をオンにするか、字幕を追加してください。"));
  const notice = cardNotice || (open && hint);
  return <div ref={workspace} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onKeyUp={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
    <div id="dock" data-menu={panel.menu}>
      <button id="launcher" aria-label="字幕とカード" title="字幕とカード (Shift+G)"
        aria-controls="tools" inert={panel.menu !== "compact"} onClick={() => command("toggle")}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round">
          <rect x="2" y="4" width="20" height="16" rx="4" />
          <path d="M6 11h3m4 0h5M6 15h6m4 0h2" />
        </svg>
      </button>
      <div id="tools" role="group" aria-label="字幕とカード" inert={!open}>
        <button title="Q" disabled={busy} onClick={() => void select(line)}>{line ? "＋ カード" : "直前の5秒"}</button>
        <button title="E" disabled={busy} onClick={() => void select(line, "", true)}>編集</button>
        <button title="G" aria-pressed={panel.transcript} onClick={() => command("transcript")}>字幕一覧</button>
        <button aria-pressed={automatic} onClick={() => pause(!automatic)}>自動停止</button>
        <input type="file" ref={file} hidden accept=".srt,.vtt,.ass,.ssa" onChange={e => void subtitles(e.currentTarget)} />
        <button disabled={busy || generating || !!generated} onClick={() => external ? attach(undefined) : file.current?.click()}>{external ? "字幕を外す" : "字幕を追加"}</button>
        <button aria-pressed={!!generated} disabled={busy && !generating} onClick={event => {
          if (event.isTrusted) void changeGenerated();
        }}>{generating ? (stage.data || "準備中") + "・中止" : generated ? "元の字幕に戻す" : "AI字幕"}</button>
        {generated && !generating && <button disabled={busy} onClick={event => {
          if (event.isTrusted) void changeGenerated("refresh");
        }}>再生成</button>}
        {generated && localGrouping && !generating && <button disabled={busy} onClick={event => {
          if (event.isTrusted) void changeGenerated("load");
        }}>区切りを再試行</button>}
        <button className="icon" aria-label="最小化" title="最小化" onClick={() => command("minimize")}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M3 8h10" /></svg>
        </button>
        <button className="icon" aria-label="メニューを隠す" title="メニューを隠す (Shift+G で再表示)" onClick={() => command("hide")}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8" /></svg>
        </button>
      </div>
      {notice && <div id="notice" role="status" onClick={() => report("")}>{notice}</div>}
      {panel.transcript && <div id="browser">
        {!lines?.length && <p>{subs.error?.message ?? "字幕一覧には時間付きの字幕が必要です。"}</p>}
        {lines?.map((cue, index) => <div key={index} aria-current={cue === line}
          ref={cue === line ? row => { if (row && !row.parentElement?.matches(":hover")) row.parentElement?.scrollTo(0, row.offsetTop - 60); } : undefined}>
          <button onClick={() => jump(cue)}>{cue.text}</button>
          <button title="保存" disabled={busy} onClick={() => void select(cue)}>＋</button>
        </div>)}
      </div>}
    </div>
    {line && !hidden && !editor && !capturing && <div id="line">
      <span data-caption-text="" onClick={e => {
        if (e.target instanceof HTMLElement) meaning.inspect(line, e.target.closest<HTMLElement>("[data-term]") ?? e.currentTarget, video);
      }}>
        {parts?.map((part, i) => <span key={i} data-term={part.lemma ?? ""}>
          {part.unknown ? <u>{part.text}</u> : part.text}
        </span>)}
      </span>
      {secondary && !!lines?.length && translation && translation !== line.text && <small>{translation}</small>}
    </div>}
    {line && meaning.picked?.cue === line && meaning.popup}
    {meaning.feedback}
    {editor}
  </div>;
}
