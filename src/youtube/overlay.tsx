import type { MarkWord, SplitLines } from "../contracts.ts";
import { useWindowKey } from "../ui.tsx";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  focusedLine, groupCue, groupLimit, Icon, locate, markLine, readSubtitles, recentClip, shortcut, SubtitleLine,
  SubtitlePanel, Transcript, useCards, useMeaning, useSubtitleSettings, useWords,
  type Annotate, type Cue, type Group, type Lookup, type Save, type SubtitleOption, type UndoCreation,
} from "../features/mining/index.ts";
import { streamingSource } from "./capture.ts";
import { displayedCaption, liveCaptions } from "./captions.ts";
import type { Command, Panel } from "./menu.ts";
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
  split: SplitLines;
  refine: SplitLines;
  captions: (id: string) => Promise<Cue[]>;
  generate: (action: SubtitleAction) => Promise<Reply>;
  save: Save;
  undo: UndoCreation;
  panel: Panel;
  command: (action: Command) => void;
};

export function Overlay({ host, video, player, id, active, connect, split, refine, lookup, markWord, captions, generate, save, undo, panel, command }: Props) {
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
  const settings = useSubtitleSettings();
  const hidden = !settings.visible;
  const [options, setOptions] = useState(false);
  const [group, setGroup] = useState<Group>();
  const meaning = useMeaning<Cue>(lookup, markWord);
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(liveCaptions());
  const words = useQuery({ queryKey: ["words"], queryFn: connect, staleTime: Infinity, gcTime: 0 });
  const subs = useQuery({
    queryKey: ["captions", id], queryFn: () => captions(id), enabled: !external,
    staleTime: Infinity, gcTime: 0,
  });
  const lines = generated ?? external ?? subs.data;
  async function changeGenerated(action?: "refresh" | "regroup") {
    if (generating) {
      await generate("cancel").catch(() => report("中止できませんでした。"));
      return;
    }
    if (generated && !action) {
      setGenerated(undefined);
      setGroup(undefined);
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
      setGroup(undefined);
      setGenerated(reply.cues);
      setLocalGrouping(!!reply.localGrouping);
      report(reply.localGrouping && action === "regroup" ? "AIでの区切りに失敗しました。この Mac で区切った字幕を表示しています。" : "");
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
    function reset() {
      live.current.reset();
      show(undefined);
      remember(undefined);
    }
    function update() {
      if (!active() || video.seeking) return;
      const now = video.currentTime;
      if (lines?.length) {
        const { current, previous } = locate(lines, now);
        show(lines[current]);
        remember(lines[previous]);
      } else {
        const result = live.current.update(displayedCaption(player), now);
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
  }, [lines, video, player, active, paused]);

  function mark(cue?: Cue) {
    const index = cue && lines ? lines.indexOf(cue) : -1;
    if (index < 0) return;
    const result = markLine(group, index);
    if (result.capped) return report("まとめられるのは" + groupLimit + "行までです。");
    setGroup(result.group);
    if (result.group && !group && !panel.transcript) command("transcript");
  }

  async function select(chosen?: Cue, target = "", preview = false) {
    if (!active() || !Number.isFinite(video.duration) || !video.duration || busy || editor) return;
    meaning.clear();
    const at = chosen && lines ? lines.indexOf(chosen) : -1;
    const grouped = group && lines && (!chosen || chosen === line || (at >= group.from && at <= group.to))
      ? groupCue(lines, group) : undefined;
    const cue = grouped ?? chosen;
    if (grouped) setGroup(undefined);
    const resume = !video.paused && !preview && !!cue?.text;
    video.pause();
    const time = video.currentTime;
    const selected = cue ?? recentClip(time, video.duration);
    const end = !lines?.length && cue && cue === line ? Math.max(selected.end, time + 0.5) : selected.end;
    const following = grouped && group ? lines?.slice(group.to + 1) ?? []
      : lines?.slice(locate(lines, selected.start).next) ?? [];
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
    if (event.key === "Escape" && (options || group)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (options) setOptions(false);
      else setGroup(undefined);
      return;
    }
    const action = shortcut(event);
    if (!action || (action === "copy" && !line)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy || event.repeat) return;
    const target = meaning.picked?.cue === line ? meaning.picked?.text ?? "" : "";
    switch (action) {
      case "save": void select(line, target); break;
      case "edit": void select(line, target, true); break;
      case "hide": meaning.clear(); settings.show(hidden); break;
      case "group": mark(lines?.[focusedLine(container) ?? -1] ?? line); break;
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

  const texts = useMemo(() => (lines ?? []).map(cue => cue.text), [lines]);
  const wordsIn = useWords(texts, line?.text, split, refine, words.data);
  const parts = line && wordsIn(line.text);
  const rows = useMemo(() => (lines ?? []).map(cue => ({ ...cue, parts: wordsIn(cue.text) })), [lines, wordsIn]);
  const source = generated ? "generated" : external ? "external" : "youtube";
  const choices: SubtitleOption[] = [
    { id: "youtube", label: "YouTube", disabled: generating },
    { id: "generated", label: "AI字幕", note: generating ? (stage.data || "準備中") + "・中止" : generated ? "" : "生成", disabled: busy && !generating },
    ...(generated && !generating ? [{ id: "refresh", label: "再生成", disabled: busy }] : []),
    ...(generated && localGrouping && !generating ? [{ id: "regroup", label: "区切りを再試行", disabled: busy }] : []),
    ...(external ? [{ id: "external", label: "追加した字幕" }] : []),
    { id: "add", label: "ファイルを追加", disabled: busy || generating },
  ];
  function choose(option: string) {
    if (option === "add") return file.current?.click();
    if (option === "refresh" || option === "regroup") return void changeGenerated(option);
    if (option === "generated") {
      if (!generated || generating) void changeGenerated();
      return;
    }
    setGroup(undefined);
    meaning.clear();
    if (generating) return;
    if (generated) setGenerated(undefined);
    if (option === "youtube") attach(undefined);
  }
  const hint = words.error?.message ||
    (!line && !lines?.length && (subs.isFetching ? "日本語字幕を取得中…" : subs.error?.message));
  const notice = cardNotice || (open && hint);
  const index = line && lines ? lines.indexOf(line) : -1;
  return <div ref={workspace} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onKeyUp={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
    <input type="file" ref={file} hidden accept=".srt,.vtt,.ass,.ssa" onChange={e => void subtitles(e.currentTarget)} />
    <div id="dock" data-menu={panel.menu}>
      <button id="launcher" aria-label="字幕とカード" aria-controls="tools" inert={panel.menu !== "compact"}
        onClick={() => command("toggle")}>
        <Icon name="captions" />
      </button>
      <div id="tools" role="group" aria-label="字幕とカード" inert={!open}>
        <button id="mineLine" disabled={busy} onClick={() => void select(line)}
          aria-label={group ? "選択した行のカードを作成" : line ? "カードを作成" : "直前の5秒からカードを作成"}>
          <Icon name="add" />
        </button>
        <button aria-label="編集して作成" disabled={busy} onClick={() => void select(line, "", true)}><Icon name="edit" /></button>
        <button aria-label="字幕一覧" aria-pressed={panel.transcript} onClick={() => command("transcript")}><Icon name="list" /></button>
        <button aria-label="字幕" aria-expanded={options} data-panel-trigger="" onClick={() => setOptions(!options)}><Icon name="captions" /></button>
        <button aria-label="最小化" onClick={() => command("minimize")}><Icon name="minimize" /></button>
        <button aria-label="メニューを隠す" onClick={() => command("hide")}><Icon name="close" /></button>
      </div>
      {open && options && <SubtitlePanel options={choices} value={source} choose={choose} close={() => setOptions(false)}
        visible={settings.visible} show={next => { meaning.clear(); settings.show(next); }}
        colour={settings.colour} paint={settings.paint} paintable={!!words.data} />}
      {notice && <div id="notice" role="status" onClick={() => report("")}>{notice}</div>}
      {panel.transcript && <div id="browser">
        <Transcript lines={rows} current={index} group={group} colour={!!words.data && settings.colour} busy={busy}
          empty={subs.error?.message ?? ""}
          jump={at => jump(rows[at])} mark={at => mark(lines?.[at])}
          inspect={(at, anchor) => { const cue = lines?.[at]; if (cue) meaning.inspect(cue, anchor, video); }}
          add={(at, preview) => void select(lines?.[at], "", preview)} />
      </div>}
    </div>
    {line && parts && !hidden && !editor && !capturing && <div id="line">
      <SubtitleLine parts={parts} colour={!!words.data && settings.colour} inspect={anchor => meaning.inspect(line, anchor, video)} />
    </div>}
    {meaning.picked && meaning.popup}
    {meaning.feedback}
    {editor}
  </div>;
}
