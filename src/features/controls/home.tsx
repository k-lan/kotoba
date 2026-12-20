import type { ReactNode } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { Button } from "./primitives.tsx";

interface Props {
  card: { due: number; reviewed: number; wake: number | null } | undefined;
  busy: boolean;
  error: string | undefined;
  start: () => void;
  stats: () => void;
  emptyAction: string;
  children: ReactNode;
}

export function HomePanel({ card, busy, error, start, stats, emptyAction, children }: Props) {
  const { due = 0, reviewed = 0, wake } = card ?? {};
  const date = new Date().toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short",
    timeZone: "Asia/Tokyo",
  });
  const progress = (100 * reviewed) / Math.max(1, reviewed + due);
  const next =
    wake && !due
      ? " · 次回 " +
        new Date(wake).toLocaleString("ja-JP", {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
  return (
    <>
      <header className="pointer-events-none absolute top-[env(safe-area-inset-top)] z-10 flex w-full max-w-210 shrink-0 [&>*]:pointer-events-auto items-center gap-1.5 px-3 py-1.5 text-sm font-medium">
        {children}
      </header>
      <div
        id="home"
        className="my-auto flex max-h-full w-full max-w-sm flex-col overflow-y-auto px-6 py-20 text-center"
      >
        <p className="text-sm font-medium tracking-wide text-neutral-400">{date}</p>
        <h1 className="mt-3 text-xl font-semibold">今日の復習</h1>
        <div className="relative mx-auto my-[min(5dvh,36px)] grid size-[min(51vw,30dvh,210px)] place-items-center">
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 -rotate-90"
            fill="none"
            strokeWidth="3.5"
            aria-hidden="true"
          >
            <circle cx="50" cy="50" r="47" stroke="currentColor" className="text-neutral-800" />
            <circle
              cx="50"
              cy="50"
              r="47"
              pathLength="100"
              stroke="currentColor"
              strokeLinecap="round"
              strokeDasharray="100"
              strokeDashoffset={100 - progress}
              className="text-emerald-200 motion-safe:transition-[stroke-dashoffset]"
            />
          </svg>
          <div className="grid gap-1">
            <span className="text-sm text-neutral-400">残り</span>
            <strong id="remaining" className="text-5xl font-medium tracking-tight tabular-nums">
              {card ? due.toLocaleString("ja-JP") : "—"}
            </strong>
          </div>
        </div>
        <div className="mb-7 text-sm text-neutral-400" aria-live="polite">
          {card ? "復習済み " + reviewed + "回" + next : error ? "" : "読み込み中…"}
        </div>
        <Button id="start" variant="default" size="lg" onClick={start} disabled={busy}>
          {card && !due ? emptyAction : reviewed ? "復習を続ける" : "復習を始める"}
          <ArrowRightIcon size={21} weight="bold" />
        </Button>
        <Button id="history" variant="ghost" className="mt-2 min-h-12 text-sm" onClick={stats}>
          統計を見る
        </Button>
      </div>
    </>
  );
}
