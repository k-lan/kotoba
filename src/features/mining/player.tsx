import type { MarkWord, SplitLines } from "../../contracts.ts";
import { useWindowKey } from "../../ui.tsx";
import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { label, preferred, type LocalVideo } from "./local.ts";
import { groupCue, groupLimit, locate, markLine, recentClip, type Annotate, type Group, type Selection } from "./model.ts";
import { lookupWord } from "./dictionary.ts";
import { useMeaning } from "./lookup.tsx";
import { useWords } from "./split.ts";
import { readSubtitles, synchronize } from "./subtitles.ts";
import { shortcut } from "./keys.ts";
import {
  focusedLine, Icon, PanelSwitch, PanelValue, SubtitleLine, SubtitlePanel, Transcript, useSubtitleSettings,
  type SubtitleOption,
} from "./captions.tsx";

type Props = {
  file: LocalVideo;
  external: { id: string; file: File } | undefined;
  markWord: MarkWord;
  annotate: Annotate | undefined;
  split: SplitLines;
  refine: SplitLines;
  busy: boolean;
  choose: () => void;
  close: () => void;
  report: (text: string) => void;
  mine: (selection: Selection, preview?: boolean) => void;
};

export function Player({ markWord, file, external, annotate, split, refine, busy, choose, close, report, mine }: Props) {
  const { info } = file;
  const meaning = useMeaning<number>(lookupWord, markWord);
  const settings = useSubtitleSettings();
  const [audio, selectAudio] = useState(() => preferred(info.audio, true));
  const [attachment, attach] = useState(external);
  const [subtitle, selectTrack] = useState(() => external ? "external" : preferred(info.subtitles, false));
  const [compatible, convert] = useState(false);
  const [offset, shift] = useState("0");
  const [failed, fail] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [rail, setRail] = useState(false);
  const [panel, setPanel] = useState(false);
  const [group, setGroup] = useState<Group>();
  const [cursor, highlight] = useState(() => locate([], 0));
  const [stopped, pin] = useState(-1);
  const position = useRef(0);
  const video = useRef<HTMLVideoElement | null>(null);
  const seek = useRef<HTMLInputElement | null>(null);
  const once = useRef<{ index: number; end: number } | null>(null);
  function changeSubtitles(value: string) {
    meaning.clear();
    selectTrack(value);
    shift("0");
    setGroup(undefined);
    pin(-1);
  }
  if (external !== attachment) {
    attach(external);
    changeSubtitles(external ? "external" : "");
  }

  const playback = useQuery({
    queryKey: ["video", info.id, audio, compatible],
    queryFn: ({ signal }) => file.play(audio, compatible, signal),
    gcTime: 0,
    staleTime: Infinity,
  });
  const subs = useQuery({
    queryKey: ["subtitles", info.id, subtitle, external?.id],
    queryFn: ({ signal }) => subtitle === "external" && external
      ? readSubtitles(external.file) : file.lines(subtitle, signal),
    enabled: !!subtitle,
    gcTime: 0,
    staleTime: Infinity,
  });
  const cues = useMemo(() => synchronize(subs.data ?? [], Number(offset) || 0, info.duration), [subs.data, info.duration, offset]);
  const texts = useMemo(() => (subs.data ?? []).map(line => line.text), [subs.data]);
  const wordsIn = useWords(texts, cues[stopped >= 0 ? stopped : cursor.current]?.text, split, refine, annotate);
  const lines = useMemo(() => cues.map(line => ({ ...line, parts: wordsIn(line.text) })), [cues, wordsIn]);
  const { current, previous, next } = stopped >= 0 && lines[stopped]
    ? { current: stopped, previous: stopped - 1, next: stopped + 1 } : cursor;
  const follow = useCallback(() => {
    const node = video.current;
    if (!node) return;
    const now = node.currentTime;
    const bar = seek.current;
    if (bar && !bar.matches(":active")) {
      bar.value = String(now);
      bar.style.setProperty("--played", (100 * now) / Math.max(1, info.duration) + "%");
    }
    const stop = once.current;
    if (stop && !node.paused && now >= stop.end - 0.02) {
      once.current = null;
      node.pause();
      pin(stop.index);
    }
    const at = locate(cues, now);
    highlight(old => old.current === at.current && old.previous === at.previous ? old : at);
  }, [cues, info.duration]);
  const watch = useCallback(() => {
    follow();
    const timer = window.setInterval(follow, 80);
    return () => clearInterval(timer);
  }, [follow]);
  const bindVideo = useCallback((node: HTMLVideoElement) => {
    if (!playback.data) return;
    video.current = node;
    node.src = playback.data;
    node.currentTime = position.current;
    return () => {
      position.current = node.currentTime;
      node.pause();
      video.current = null;
    };
  }, [playback.data]);

  const idle = useCallback((node: HTMLDivElement) => {
    let timer = 0;
    function wake() {
      node.dataset["active"] = "";
      clearTimeout(timer);
      timer = window.setTimeout(() => delete node.dataset["active"], 2500);
    }
    wake();
    node.addEventListener("pointermove", wake);
    node.addEventListener("focusin", wake);
    return () => {
      clearTimeout(timer);
      node.removeEventListener("pointermove", wake);
      node.removeEventListener("focusin", wake);
    };
  }, []);

  function start(node: HTMLVideoElement) {
    void node.play().catch(error => {
      if (error.name !== "AbortError") fail(true);
    });
  }
  function toggle() {
    const node = video.current;
    if (!node) return;
    once.current = null;
    if (node.paused) start(node);
    else node.pause();
  }
  function jump(index: number, single = false) {
    const node = video.current;
    const line = lines[index];
    if (!node || !line) return;
    meaning.clear();
    once.current = single ? { index, end: line.end } : null;
    node.currentTime = line.start + Math.min(0.01, (line.end - line.start) / 2);
    pin(-1);
    follow();
    start(node);
  }
  function card(selected?: number, target = "", preview = false) {
    const node = video.current;
    if (!node) return;
    meaning.clear();
    node.pause();
    const time = node.currentTime;
    const at = locate(lines, time);
    const grouped = group && (selected === undefined || (selected >= group.from && selected <= group.to))
      ? groupCue(lines, group) : undefined;
    if (grouped && group) {
      setGroup(undefined);
      mine({ source: file.source(audio), cue: grouped, following: lines.slice(group.to + 1), time, target }, preview);
      return;
    }
    const index = selected ?? (!node.seeking && stopped >= 0 && lines[stopped] ? stopped : at.current);
    const cue = lines[index] ?? recentClip(time, info.duration);
    const following = lines.slice(index < 0 ? at.next : index + 1);
    mine({ source: file.source(audio), cue, following, time, target }, preview);
  }
  function mark(index: number) {
    const result = markLine(group, index);
    if (result.capped) return report("まとめられるのは" + groupLimit + "行までです。");
    setGroup(result.group);
    if (result.group && !group) setRail(true);
  }
  function fullscreen(container: Element | null | undefined) {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void container?.requestFullscreen().catch(() => report("全画面にできません。"));
  }
  const workspace = useRef<HTMLDivElement>(null);
  useWindowKey(event => {
    const container = workspace.current;
    if (!container) return;
    if (document.querySelector("dialog[open]") || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
      (event.target instanceof Element && event.target.matches("input,select,textarea"))) return;
    if (meaning.shortcut(event, container)) return;
    const key = event.key.toLowerCase();
    const action = key === "m" ? "save" : shortcut({
      key: event.key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false,
    }, true);
    const picked = meaning.picked;
    if (key === "escape") {
      if (panel) setPanel(false);
      else if (group) setGroup(undefined);
      else return;
    }
    else if (key === " ") toggle();
    else if (key === "r") jump(current, true);
    else if (action === "save" || action === "edit") {
      if (event.repeat || busy) return;
      card(picked?.cue, picked?.text ?? "", action === "edit" || event.shiftKey);
    }
    else if (action === "previous") jump(previous);
    else if (action === "next") jump(next);
    else if (action === "replay") jump(current >= 0 ? current : previous);
    else if (action === "hide") { meaning.clear(); settings.show(!settings.visible); }
    else if (action === "browser") setRail(!rail);
    else if (action === "fullscreen") fullscreen(container);
    else if (action === "group") mark(focusedLine(container) ?? current);
    else if (action === "copy" && lines[current]) void navigator.clipboard.writeText(lines[current].text)
      .catch(() => report("コピーできません。"));
    else return;
    event.preventDefault();
  });

  const options: SubtitleOption[] = [
    ...info.subtitles.map(track => ({ id: String(track.index), label: label(track) })),
    ...(external ? [{ id: "external", label: external.file.name }] : []),
    { id: "add", label: "ファイルを追加" },
    { id: "", label: "なし" },
  ];
  const line = lines[current];
  const status = subs.error?.message ?? (subs.isFetching ? "字幕を読み込み中…" : "");
  return <div id="workspace" ref={workspace} data-rail={rail ? "" : undefined} data-playing={playing ? "" : undefined}>
    <span hidden ref={watch} />
    <div id="stage" ref={idle}>
      {playback.data ? <video id="movie" ref={bindVideo} playsInline
        onClick={toggle}
        onError={() => fail(true)}
        onSeeking={() => pin(-1)}
        onPlay={() => { meaning.clear(); pin(-1); setPlaying(true); }}
        onPause={() => setPlaying(false)}>
      </video> : <div id="movie" role="status">
        {playback.error?.message ?? (compatible ? "変換中… 数分かかることがあります。" : "再生の準備中…")}
      </div>}
      <button type="button" id="exitMining" className="stage-button" aria-label="動画を閉じる" disabled={busy} onClick={close}>
        <Icon name="close" />
      </button>
      {failed && <p id="playFailure" role="alert">再生できません。互換モードをお試しください。</p>}
      {!lines.length && status && <p id="lineHint" role="status">{status}</p>}
      {line && settings.visible && <SubtitleLine parts={line.parts} colour={!!annotate && settings.colour}
        inspect={anchor => meaning.inspect(current, anchor, video.current)} />}
      <div id="transport">
        <button type="button" className="stage-button" aria-label={playing ? "一時停止" : "再生"} disabled={!playback.data} onClick={toggle}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <input id="seek" ref={seek} type="range" aria-label="再生位置" min={0} max={info.duration} step={0.1}
          defaultValue={0} disabled={!playback.data} onInput={event => {
            const node = video.current;
            if (!node) return;
            once.current = null;
            node.currentTime = event.currentTarget.valueAsNumber;
            event.currentTarget.style.setProperty("--played", (100 * node.currentTime) / Math.max(1, info.duration) + "%");
          }} />
        <button type="button" className="stage-button" aria-label="前の行" disabled={previous < 0} onClick={() => jump(previous)}><Icon name="previous" /></button>
        <button type="button" className="stage-button" aria-label="リプレイ" disabled={current < 0} onClick={() => jump(current, true)}><Icon name="replay" /></button>
        <button type="button" className="stage-button" aria-label="次の行" disabled={next >= lines.length} onClick={() => jump(next)}><Icon name="next" /></button>
        <button type="button" id="mineLine" className="stage-button" disabled={!playback.data || busy}
          aria-label={group ? "選択した行のカードを作成" : current >= 0 ? "カードを作成" : "直前の5秒からカードを作成"}
          onClick={event => card(undefined, "", event.shiftKey)}>
          <Icon name="add" />
        </button>
        <button type="button" className="stage-button" aria-label="編集して作成" disabled={!playback.data || busy} onClick={() => card(undefined, "", true)}><Icon name="edit" /></button>
        <button type="button" className="stage-button" aria-label="字幕一覧" aria-pressed={rail} onClick={() => setRail(!rail)}><Icon name="list" /></button>
        <button type="button" className="stage-button" aria-label="字幕" aria-expanded={panel} data-panel-trigger="" onClick={() => setPanel(!panel)}><Icon name="captions" /></button>
        <button type="button" className="stage-button" aria-label="全画面" onClick={event => fullscreen(event.currentTarget.closest("#workspace"))}><Icon name="fullscreen" /></button>
      </div>
      {panel && <SubtitlePanel options={options} value={subtitle} close={() => setPanel(false)}
        choose={id => id === "add" ? choose() : changeSubtitles(id)}
        visible={settings.visible} show={next => { meaning.clear(); settings.show(next); }}
        colour={settings.colour} paint={settings.paint} paintable={!!annotate}>
        <PanelValue label="音声">
          <select id="soundTrack" value={audio} onChange={event => { fail(false); selectAudio(event.target.value); }}>
            {info.audio.map(track => <option key={track.index} value={track.index}>{label(track)}</option>)}
          </select>
        </PanelValue>
        <PanelValue label="ずれ（秒）">
          <input id="offset" type="number" step="0.1" value={offset} onChange={event => { shift(event.target.value); pin(-1); }} />
        </PanelValue>
        <PanelSwitch label="互換モード" on={compatible} change={next => { fail(false); convert(next); }} />
      </SubtitlePanel>}
      {meaning.popup}
      {meaning.feedback}
    </div>
    {rail && <Transcript lines={lines} current={current} group={group} colour={!!annotate && settings.colour}
      busy={!playback.data || busy} empty={status}
      jump={jump} mark={mark}
      inspect={(index, anchor) => meaning.inspect(index, anchor, video.current)}
      add={(index, preview) => card(index, "", preview)} />}
  </div>;
}
