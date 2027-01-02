import type { MarkWord, SplitLines } from "../contracts.ts";
import { useWindowKey } from "../ui.tsx";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  focusedLine, IconButton, locate, mineLabel, readSubtitles, recentClip, shortcut, SubtitleLine, SubtitlePanel,
  trackTime, Transcript, typing, Understood, unknownWords, useCards, useGroup, useMeaning, useSubtitleSettings, useWords,
  type Annotate, type Cue, type Lookup, type ReportTime, type Save, type SubtitleOption, type UndoCreation,
} from "../features/mining/index.ts";
import type { Marked } from "../features/vocabulary/index.ts";
import { OverlayEditor } from "./editor.tsx";
import { liveCaptions } from "./captions.ts";
import type { Command, Panel } from "./menu.ts";
import type { Reply, SubtitleAction } from "./bridge.ts";
import type { Site } from "./site.ts";

const kana = /[ぁ-ゖァ-ヺ]/;

type Props = {
  site: Site;
  host: HTMLElement;
  video: HTMLVideoElement;
  player: HTMLElement;
  id: string;
  active: () => boolean;
  lookup: Lookup;
  markWord: MarkWord;
  dictionary: (term: string) => void;
  connect: () => Promise<Marked[]>;
  connectCommon: () => Promise<ReadonlySet<string>>;
  annotate: (words: Marked[], common?: ReadonlySet<string>) => Annotate;
  split: SplitLines;
  refine: SplitLines;
  captions: (id: string) => Promise<Cue[]>;
  generate: (action: SubtitleAction) => Promise<Reply>;
  save: Save;
  undo: UndoCreation;
  reportTime: ReportTime;
  panel: Panel;
  command: (action: Command) => void;
};

export function Overlay({ site, host, video, player, id, active, connect, connectCommon, annotate, split, refine, lookup, markWord, dictionary, captions, generate, save, undo, reportTime, panel, command }: Props) {
  const open = panel.menu === "open";
  const { editor, capturing, busy, notice: cardNotice, report, mine, chooser } = useCards(save, undo, OverlayEditor);
  const [external, attach] = useState<Cue[]>();
  const [generated, setGenerated] = useState<Cue[]>();
  const [generating, setGenerating] = useState(false);
  const [localGrouping, setLocalGrouping] = useState(false);
  const [options, setOptions] = useState(false);
  const stage = useQuery({
    queryKey: ["generation", id], enabled: generating && open, gcTime: 0, refetchInterval: 1000, retry: false,
    queryFn: async () => {
      const reply = await generate("status");
      return "stage" in reply ? reply.stage : "";
    },
  });
  const price = useQuery({
    queryKey: ["price", id, !!generated], enabled: site.generates && options && !generating && active() && Number.isFinite(video.duration), gcTime: 0,
    queryFn: async () => {
      const reply = await generate("price");
      return "refresh" in reply ? reply : null;
    },
  });
  const [line, show] = useState<Cue>();
  const [previous, remember] = useState<Cue>();
  const meaning = useMeaning<Cue>(lookup, markWord, dictionary);
  const settings = useSubtitleSettings(meaning.clear);
  const hidden = !settings.visible;
  const { group, ungroup, mark, take } = useGroup(report, () => { if (!panel.transcript) command("transcript"); });
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(liveCaptions());
  const words = useQuery({ queryKey: ["words"], queryFn: connect, staleTime: Infinity, gcTime: 0 });
  const common = useQuery({ queryKey: ["commonTerms"], queryFn: connectCommon, staleTime: Infinity });
  const paint = useMemo(() => words.data && annotate(words.data, common.data), [words.data, common.data, annotate]);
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
      ungroup();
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
      ungroup();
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
        const result = live.current.update(site.caption(player), now);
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
  }, [lines, video, player, active, paused, site]);

  async function select(chosen?: Cue, target = "", preview = false) {
    if (!active() || !Number.isFinite(video.duration) || !video.duration || busy || editor) return;
    meaning.clear();
    const grouped = lines && take(lines, chosen && chosen !== line ? lines.indexOf(chosen) : undefined);
    const cue = grouped?.cue ?? chosen;
    const resume = !video.paused && !preview && !!cue?.text;
    video.pause();
    const time = video.currentTime;
    const selected = cue ?? recentClip(time, video.duration);
    const end = !lines?.length && cue && cue === line ? Math.max(selected.end, time + 0.5) : selected.end;
    const following = grouped?.following ?? lines?.slice(locate(lines, selected.start).next) ?? [];
    await mine({
      source: site.source(video, id, active), cue: { ...selected, end }, following, time,
      target: /[\p{L}\p{N}]/u.test(target) ? target : "",
      unknown: unknownWords((grouped?.texts ?? [selected.text]).map(wordsIn)),
    }, preview);
    if (resume && active()) void video.play().catch(() => {});
  }

  function jump(cue?: Cue) {
    if (!cue || busy) return;
    meaning.clear();
    site.seek(video, cue.start + 0.01);
    void video.play().catch(() => {});
  }

  const index = line && lines ? lines.indexOf(line) : -1;
  const workspace = useRef<HTMLDivElement>(null);
  useWindowKey(event => {
    const container = workspace.current;
    if (!container) return;
    if (!active() || !event.isTrusted || editor) return;
    if (typing(event.target)) return;
    if (!busy && meaning.shortcut(event, container)) return;
    if (event.key === "Escape" && (options || group)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (options) setOptions(false);
      else ungroup();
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
      case "hide": settings.show(hidden); break;
      case "group": mark(focusedLine(container) ?? index); break;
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
  const japanese = useMemo(() => texts.some(text => kana.test(text)), [texts]);
  const time = useCallback((node: HTMLElement) => trackTime(node, () =>
    active() && !video.paused && !video.seeking && video.readyState > 2 &&
      (node.dataset["japanese"] !== undefined || kana.test(document.title)), reportTime), [active, video, reportTime]);
  const { wordsIn, understanding } = useWords(texts, line?.text, split, refine, paint);
  const parts = line && wordsIn(line.text);
  const rows = useMemo(() => (lines ?? []).map(cue => ({ ...cue, parts: wordsIn(cue.text) })), [lines, wordsIn]);
  const source = generated ? "generated" : external ? "external" : site.key;
  const choices: SubtitleOption[] = [
    { id: site.key, label: site.name, disabled: generating },
    ...(site.generates ? [{ id: "generated", label: "AI字幕", note: generating ? (stage.data || "準備中") + "・中止" : generated ? "" : price.data ? price.data.load || "保存済み" : "", disabled: busy && !generating }] : []),
    ...(generated && !generating ? [{ id: "refresh", label: "再生成", note: price.data?.refresh ?? "", disabled: busy }] : []),
    ...(generated && localGrouping && !generating ? [{ id: "regroup", label: "区切りを再試行", note: price.data?.regroup ?? "", disabled: busy }] : []),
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
    ungroup();
    meaning.clear();
    if (generating) return;
    if (generated) setGenerated(undefined);
    if (option === site.key) attach(undefined);
  }
  const hint = words.error?.message ||
    (!line && !lines?.length && (subs.isFetching ? "日本語字幕を取得中…" : subs.error?.message));
  const notice = cardNotice || (open && !options && !panel.transcript && hint);
  return <div ref={workspace} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onKeyUp={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
    <span hidden ref={time} data-working={editor || busy ? "" : undefined} data-japanese={japanese ? "" : undefined} />
    <input type="file" ref={file} hidden accept=".srt,.vtt,.ass,.ssa" onChange={e => void subtitles(e.currentTarget)} />
    <div id="dock" data-menu={panel.menu}>
      <IconButton id="launcher" icon="captions" label="字幕とカード" aria-controls="tools" inert={panel.menu !== "compact"}
        onClick={() => command("toggle")} />
      <div id="tools" role="group" aria-label="字幕とカード" inert={!open}>
        <IconButton id="mineLine" icon="add" label={mineLabel(group, !!line)} disabled={busy} onClick={() => void select(line)} />
        <IconButton icon="edit" label="編集して作成" disabled={busy} onClick={() => void select(line, "", true)} />
        <IconButton icon="list" label="字幕一覧" aria-pressed={panel.transcript} onClick={() => command("transcript")} />
        <IconButton icon="captions" label="字幕" aria-expanded={options} data-panel-trigger="" onClick={() => setOptions(!options)} />
        <IconButton icon="minimize" label="最小化" onClick={() => command("minimize")} />
        <IconButton icon="close" label="メニューを隠す" onClick={() => command("hide")} />
      </div>
      {understanding && panel.menu !== "hidden" && <Understood {...understanding} />}
      {open && options && <SubtitlePanel options={choices} value={source} choose={choose} close={() => setOptions(false)}
        settings={settings} paintable={!!words.data} />}
      {notice && <div id="notice" role="status" onClick={() => report("")}>{notice}</div>}
      {panel.transcript && <div id="browser">
        <Transcript lines={rows} current={index} group={group} colour={!!words.data && settings.colour} busy={busy}
          empty={subs.error?.message ?? (subs.isFetching ? "日本語字幕を取得中…" : "時刻付きの日本語字幕はありません。")}
          jump={at => jump(rows[at])} mark={mark}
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
    {chooser}
  </div>;
}
