import { useRef, type ReactNode } from "react";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/Play";
import { TelevisionSimpleIcon } from "@phosphor-icons/react/TelevisionSimple";
import { XIcon } from "@phosphor-icons/react/X";
import { YoutubeLogoIcon } from "@phosphor-icons/react/YoutubeLogo";
import { clock } from "../../contracts.ts";
import { Button, rowHighlight } from "../../ui.tsx";
import { useCards } from "./cards.tsx";
import { EditorDialog } from "./editor.tsx";
import type { Save, UndoCreation } from "./model.ts";
import { useOpening, type Movie } from "./opening.ts";

interface Props {
  visit: (site: "youtube" | "netflix") => void;
  resume: () => void;
  progress: { site?: "youtube" | "netflix"; title: string; time: number } | undefined;
  movie: Movie | undefined;
  reopen: () => void;
  play: (movie?: Movie) => void;
  save: Save;
  undo: UndoCreation;
  children: ReactNode;
}

function Resume({ icon, title, time, open, close, inset }: {
  icon: ReactNode;
  title: string;
  time: number;
  open: () => void;
  close?: () => void;
  inset?: boolean;
}) {
  return (
    <li className={rowHighlight + " flex items-center" + (inset ? " pr-11" : "")}>
      <Button variant="row" size="none" className="min-h-14 min-w-0 flex-1 shrink gap-3 px-1 sm:gap-4" aria-label={title + " の続きを見る"} onClick={open}>
        <span className="shrink-0 text-subtle">{icon}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        <span className="text-sm text-subtle tabular-nums">{clock(time)}</span>
        <PlayIcon size={18} weight="fill" className="shrink-0 text-oak" />
      </Button>
      {close && <Button variant="ghost" size="icon" aria-label={title + " を閉じる"} onClick={close}><XIcon size={16} /></Button>}
    </li>
  );
}

export function Links({ visit, resume, progress, movie, reopen, play, save, undo, children }: Props) {
  const { editing, edit, busy, notice, report, editor } = useCards(save, undo, EditorDialog);
  const { opening, open, choose, cancel, scope } = useOpening(play, report);
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div
      ref={scope}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !editing && !opening) void open(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        hidden
        id="movieFile"
        ref={picker}
        type="file"
        multiple
        accept=".mkv,.srt,.vtt,.ass,.ssa"
        onChange={(e) => choose(e.currentTarget)}
      />
      <section aria-label="動画と例文" className="mt-10">
        <div className="flex flex-wrap items-center gap-3">
          <Button id="watch" onClick={() => visit("youtube")}>
            <YoutubeLogoIcon size={20} className="text-oak" />
            YouTube
          </Button>
          {window.kotoba?.netflix && <Button id="netflix" onClick={() => visit("netflix")}>
            <TelevisionSimpleIcon size={20} className="text-oak" />
            Netflix
          </Button>}
          <Button id="chooseMovie" disabled={opening} onClick={() => picker.current?.click()}>
            <FilmStripIcon size={20} className="text-oak" />
            動画ファイル
          </Button>
          <Button id="writeCard" variant="ghost" className="text-sm" onClick={() => edit("manual")}>
            <PencilSimpleIcon size={18} />
            手入力でカードを作る
          </Button>
          {opening && <span className="flex items-center gap-2 text-sm text-subtle">
            <span role="status">動画と字幕を読み込み中…</span>
            <Button size="sm" onClick={cancel}>キャンセル</Button>
          </span>}
        </div>
        <p role="status" className="mine-status mt-3 text-sm text-subtle">{notice}</p>
        {(progress || movie) && <>
          <h2 className="mt-8 mb-2 text-sm text-subtle">続きを見る</h2>
          <ul id="resume">
            {movie && <Resume icon={<FilmStripIcon size={20} />} title={movie.file.name} time={movie.time} open={reopen} close={() => play()} />}
            {progress && <Resume icon={progress.site === "netflix" ? <TelevisionSimpleIcon size={20} /> : <YoutubeLogoIcon size={20} />} title={progress.title} time={progress.time} open={resume} inset={!!movie} />}
          </ul>
        </>}
      </section>
      {children}
      {editor}
    </div>
  );
}
