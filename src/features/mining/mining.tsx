import type { MarkWord, SplitLines } from "../../contracts.ts";
import { useCallback, useRef, useState } from "react";
import { useCards } from "./cards.tsx";
import { EditorDialog } from "./editor.tsx";
import { Player } from "./player.tsx";
import { saveTime, trackTime } from "./time.ts";
import { subtitleFile, useOpening, type Movie } from "./opening.ts";
import type { Find } from "./dictionary.ts";
import type { Annotate, Save, UndoCreation } from "./model.ts";

interface Props {
  movie: Movie;
  play: (movie: Movie) => void;
  leave: () => void;
  left: (time: number) => void;
  markWord: MarkWord;
  dictionary: (term: string) => void;
  find: Find;
  annotate: Annotate | undefined;
  split: SplitLines;
  refine: SplitLines;
  save: Save;
  undo: UndoCreation;
}

export function Mining({ movie, play, leave, left, markWord, dictionary, find, annotate, split, refine, save, undo }: Props) {
  const [external, setExternal] = useState(movie.subtitles);
  const { editing, busy, notice, report, mine, editor, chooser } = useCards(save, undo, EditorDialog);
  const { opening, open, choose, scope } = useOpening(play, report, (file) => setExternal(subtitleFile(file)));
  const subtitles = useRef<HTMLInputElement>(null);
  const time = useCallback((node: HTMLElement) => trackTime(node, () => {
    const video = node.parentElement?.querySelector("video");
    return !!video && !video.paused && !video.seeking && video.readyState > 2;
  }, saveTime), []);
  return (
    <div
      id="mining"
      ref={scope}
      aria-busy={busy}
      className="min-h-0 w-full flex-1"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !editing && !opening) void open(Array.from(e.dataTransfer.files));
      }}
    >
      <span hidden ref={time} data-working={editing || busy ? "" : undefined} />
      <input
        hidden
        id="subtitleFile"
        ref={subtitles}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => choose(e.currentTarget)}
      />
      <div id="playback">
        <Player
          file={movie.file}
          external={external}
          annotate={annotate}
          split={split}
          refine={refine}
          markWord={markWord}
          dictionary={dictionary}
          find={find}
          busy={busy}
          leave={leave}
          left={left}
          report={report}
          choose={() => subtitles.current?.click()}
          mine={mine}
        />
      </div>
      <p role="status" className="mine-status">{opening ? "動画と字幕を読み込み中…" : notice}</p>
      {editor}
      {chooser}
    </div>
  );
}
