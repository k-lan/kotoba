import type { MarkWord } from "../../contracts.ts";
import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { label, preferred, type LocalVideo } from "./local.ts";
import { clock, locate, pausedCue, recentClip, type Annotate, type Selection } from "./model.ts";
import { lookupWord } from "./dictionary.ts";
import { splitWords, useMeaning } from "./lookup.tsx";
import { readSubtitles, synchronize } from "./subtitles.ts";

type Props = {
  file: LocalVideo;
  external: { id: string; file: File } | undefined;
  markWord: MarkWord;
  annotate: Annotate | undefined;
  choose: () => void;
  mine: (selection: Selection, preview?: boolean) => void;
};

function scroll(row: HTMLDivElement | null) {
  if (!row) return;
  const list = row.parentElement;
  if (list && !list.matches(":hover")) list.scrollTop = row.offsetTop - list.clientHeight / 3;
}

function caption(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
}

export function Player({ markWord, file, external, annotate, choose, mine }: Props) {
  const { info } = file;
  const meaning = useMeaning<number>(lookupWord, markWord);
  const [audio, selectAudio] = useState(() => preferred(info.audio, true));
  const [attachment, attach] = useState(external);
  const [subtitle, selectTrack] = useState(() => external ? "external" : preferred(info.subtitles, false));
  const [compatible, convert] = useState(false);
  const [offset, shift] = useState("0");
  const [search, filter] = useState("");
  const [underline, mark] = useState(true);
  const [automatic, pause] = useState(false);
  const [track, setTrack] = useState<TextTrack>();
  const [failed, fail] = useState(false);
  const [cursor, highlight] = useState(() => locate([], 0));
  const [stopped, pin] = useState(-1);
  const position = useRef(file.start);
  const video = useRef<HTMLVideoElement | null>(null);
  const replay = useRef<VTTCue | null>(null);
  function changeSubtitles(value: string) {
    meaning.clear();
    selectTrack(value);
    shift("0");
    filter("");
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
  const lines = useMemo(() => synchronize(subs.data ?? [], Number(offset) || 0, info.duration)
    .map(line => ({
      ...line,
      parts: (annotate ?? splitWords)(line.text),
    })), [subs.data, info.duration, offset, annotate]);
  const { current, previous, next } = stopped >= 0 && lines[stopped]
    ? { current: stopped, previous: stopped - 1, next: stopped + 1 } : cursor;
  const follow = useCallback(() => {
    const now = video.current?.currentTime ?? 0;
    const at = locate(lines, now);
    highlight(old => old.current === at.current && old.previous === at.previous ? old : at);
  }, [lines]);
  const bindVideo = useCallback((node: HTMLVideoElement) => {
    if (!playback.data) return;
    video.current = node;
    const url = typeof playback.data === "string" ? playback.data : URL.createObjectURL(playback.data);
    node.src = url;
    setTrack(node.addTextTrack("subtitles", "字幕", "ja"));
    node.currentTime = position.current;
    return () => {
      position.current = node.currentTime;
      node.pause();
      video.current = null;
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, [playback.data]);
  const bindText = useCallback(() => {
    if (!track) return;
    track.mode = "showing";
    pin(-1);
    follow();
    track.addEventListener("cuechange", follow);
    for (const line of lines) {
      const body = line.parts.map(part => underline && part.unknown ? "<u>" + caption(part.text) + "</u>" : caption(part.text)).join("");
      const cue = new VTTCue(line.start, line.end, body);
      cue.pauseOnExit = automatic;
      track.addCue(cue);
    }
    return () => {
      track.removeEventListener("cuechange", follow);
      while (track.cues?.[0]) track.removeCue(track.cues[0]);
      replay.current = null;
    };
  }, [track, lines, automatic, follow, underline]);

  function jump(index: number, once = false) {
    const node = video.current;
    const line = lines[index];
    if (!node || !line) return;
    if (replay.current) replay.current.pauseOnExit = automatic;
    const cue = node.textTracks[0]?.cues?.[index];
    replay.current = once && cue instanceof VTTCue ? cue : null;
    if (replay.current) replay.current.pauseOnExit = true;
    node.currentTime = line.start + Math.min(0.01, (line.end - line.start) / 2);
    pin(-1);
    follow();
    void node.play().catch(error => {
      if (error.name !== "AbortError") fail(true);
    });
  }
  function select(selected?: number, target = "", preview = false) {
    const node = video.current;
    if (!node) return;
    meaning.clear();
    node.pause();
    const time = node.currentTime;
    const at = locate(lines, time);
    const index = selected ?? (!node.seeking && stopped >= 0 && lines[stopped] ? stopped : at.current);
    const cue = lines[index] ?? recentClip(time, info.duration);
    const following = lines.slice(index < 0 ? at.next : index + 1);
    mine({ source: file.source(audio), cue, following, time, target }, preview);
  }
  function keys(container: HTMLDivElement) {
    function handle(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]") || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof Element && event.target.matches("input,select,textarea"))) return;
      if (meaning.shortcut(event, container)) return;
      const key = event.key.toLowerCase();
      if ((key === "q" || key === "m" || key === "e") && !event.repeat) {
        const picked = meaning.picked;
        select(picked?.cue, picked?.text ?? "", key === "e" || event.shiftKey);
      }
      else if (key === "r") jump(current, true);
      else if (event.target === video.current) return;
      else if (key === "arrowleft") jump(previous);
      else if (key === "arrowright") jump(next);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }

  const term = search.trim().toLowerCase();
  const noResults = term && !lines.some(line => line.text.toLowerCase().includes(term));
  return <div id="workspace" ref={keys}>
    <div className="mine-player">
      {playback.data ? <video id="movie" ref={bindVideo} controls playsInline
        onError={() => fail(true)}
        onTimeUpdate={follow}
        onSeeking={() => pin(-1)}
        onPlay={() => { meaning.clear(); pin(-1); }}
        onPause={e => {
          if (automatic || replay.current) pin(pausedCue(lines, e.currentTarget.currentTime));
          if (replay.current) replay.current.pauseOnExit = automatic;
          replay.current = null;
        }}>
      </video> : <div id="movie" className="grid place-items-center text-sm text-neutral-300" role="status">
        {playback.error?.message ?? (compatible ? "変換中… 数分かかることがあります。" : "再生の準備中…")}
      </div>}
      {failed && <p role="alert">再生できません。互換モードをお試しください。</p>}
      <div className="mine-bar" id="transport">
        <button disabled={previous < 0} onClick={() => jump(previous)} aria-label="前の行">←</button>
        <button disabled={current < 0} onClick={() => jump(current, true)} title="R">リプレイ</button>
        <button disabled={next >= lines.length} onClick={() => jump(next)} aria-label="次の行">→</button>
        <button className="primary" id="mineLine" disabled={!playback.data} title="Q" onClick={e => select(undefined, "", e.shiftKey)}>
          {current >= 0 ? "＋ カード" : "直前の5秒"}
        </button>
        {current >= 0 && <button title="E" onClick={() => select(undefined, "", true)}>編集</button>}
      </div>
      <div className="mine-settings">
        <label>音声<select id="soundTrack" value={audio} onChange={e => { fail(false); setTrack(undefined); selectAudio(e.target.value); }}>
          {info.audio.map(t => <option key={t.index} value={t.index}>{label(t)}</option>)}
        </select></label>
        <label>字幕<select id="textTrack" value={subtitle} onChange={e => changeSubtitles(e.target.value)}>
          <option value="">なし</option>
          {info.subtitles.map(t => <option key={t.index} value={t.index}>{label(t)}</option>)}
          {external && <option value="external">{external.file.name}</option>}
        </select></label>
        <button id="chooseSubs" onClick={choose}>字幕を追加</button>
        <label>ずれ（秒）<input id="offset" type="number" step="0.1" value={offset} onChange={e => {
          shift(e.target.value); pin(-1);
        }} /></label>
      </div>
      <div className="mine-options">
        <label><input id="autoPause" type="checkbox" checked={automatic} onChange={e => pause(e.target.checked)} />行ごとに停止</label>
        <label><input id="underline" type="checkbox" disabled={!annotate} checked={!!annotate && underline}
          onChange={e => mark(e.target.checked)} />未習得に下線</label>
        <label><input type="checkbox" checked={compatible} onChange={e => { fail(false); setTrack(undefined); convert(e.target.checked); }} />互換モード</label>
      </div>
    </div>
    <div id="transcript" ref={bindText}>
      <input id="findLine" type="search" placeholder="字幕を検索" value={search} onChange={e => filter(e.target.value)} />
      <div id="lines">
        {lines.map((line, i) => line.text.toLowerCase().includes(term) &&
          <div key={i} aria-current={i === current} ref={i === current && !term ? scroll : undefined}>
            <button onClick={e => {
              if (!(e.target instanceof HTMLElement)) return;
              const word = e.target.closest<HTMLElement>("[data-term]");
              if (word || e.target.closest("[data-caption-text]")) meaning.inspect(i, word ?? e.target, video.current);
              else jump(i);
            }}>
              <time>{clock(line.start)}</time>
              <span data-caption-text="">{line.parts.map((p, j) =>
                <span key={j} data-term={p.lemma ?? ""}>{underline && p.unknown ? <u>{p.text}</u> : p.text}</span>)}</span>
            </button>
            <button aria-label={clock(line.start) + " のカードを作成"} disabled={!playback.data} onClick={e => select(i, "", e.shiftKey)}>＋</button>
          </div>)}
      </div>
      {!lines.length && <p id="lineHint">{subs.error?.message ?? (subs.isFetching ? "字幕を読み込み中…" :
        "字幕を追加するか、動画を一時停止して直前の5秒からカードを作成できます。")}</p>}
      {noResults && <small>一致する字幕はありません。</small>}
      {meaning.popup}
      {meaning.feedback}
    </div>
  </div>;
}
