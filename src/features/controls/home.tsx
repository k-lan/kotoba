import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { ChartBarIcon } from "@phosphor-icons/react/ChartBar";
import { Button } from "../../ui.tsx";

interface Props {
  card: { due: number; reviewed: number; wake: number | null } | undefined;
  busy: boolean;
  error: string | undefined;
  start: () => void;
  stats: () => void;
  emptyAction: string;
}

export function HomePanel({ card, busy, error, start, stats, emptyAction }: Props) {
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
    <div
      id="home"
      className="my-auto flex w-full max-w-[294px] flex-col items-center px-6 py-6 text-center compact:grid compact:max-w-[524px] compact:grid-cols-[1fr_246px] compact:gap-x-6 compact:py-2"
    >
      <p className="text-sm font-medium tracking-wide text-subtle">{date}</p>
      <h1 className="mt-2 text-2xl font-semibold">今日の復習</h1>
      <div className="relative mx-auto mt-[clamp(16px,4dvh,32px)] mb-3 grid size-[clamp(128px,min(59vw,34dvh),240px)] place-items-center compact:col-start-1 compact:row-span-5 compact:row-start-1 compact:my-0 compact:size-[min(40dvh,190px)]">
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 -rotate-90"
          fill="none"
          strokeWidth="3.8"
          aria-hidden="true"
        >
          <circle cx="50" cy="50" r="47" stroke="currentColor" className="text-[#242b27]" />
          <circle
            cx="50"
            cy="50"
            r="47"
            pathLength="100"
            stroke="currentColor"
            strokeLinecap="round"
            opacity={reviewed ? 1 : 0}
            strokeDasharray="100"
            strokeDashoffset={100 - progress}
            className="text-mint motion-safe:transition-[stroke-dashoffset]"
          />
        </svg>
        <div className="grid gap-1">
          <span className="text-sm text-subtle">残り</span>
          <strong
            id="remaining"
            className={
              "leading-[1.1] font-medium tracking-[-0.065em] tabular-nums " +
              (due >= 1000 ? "text-4xl" : "text-[clamp(2.6rem,9dvh,4.5rem)]")
            }
          >
            {card ? due.toLocaleString("ja-JP") : "—"}
          </strong>
          <span className="text-sm text-subtle">枚</span>
        </div>
      </div>
      <div
        className="mb-[clamp(16px,4dvh,32px)] text-sm text-subtle compact:mt-2 compact:mb-4"
        aria-live="polite"
      >
        {card
          ? "復習済み " + reviewed.toLocaleString() + " / " + (reviewed + due).toLocaleString() + next
          : error
            ? ""
            : "読み込み中…"}
      </div>
      <Button id="start" className="w-full" variant="default" size="lg" onClick={start} disabled={busy}>
        {card && !due ? emptyAction : reviewed ? "復習を続ける" : "復習を始める"}
        <ArrowRightIcon size={21} weight="bold" />
      </Button>
      <Button id="history" variant="ghost" className="mt-2 min-h-11 text-sm text-subtle" onClick={stats}>
        <ChartBarIcon size={17} />
        統計を見る
      </Button>
    </div>
  );
}
