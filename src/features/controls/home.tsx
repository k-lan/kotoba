import type { ReactNode } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { Button, Placeholder, RollingNumber } from "../../ui.tsx";

interface Props {
  card: { due: number; reviewed: number; wake: number | null } | undefined;
  busy: boolean;
  error: string | undefined;
  start: () => void;
  emptyAction: string;
  week: ReactNode;
  children: ReactNode;
}

export function HomePanel({ card, busy, error, start, emptyAction, week, children }: Props) {
  const { due = 0, reviewed = 0, wake } = card ?? {};
  const date = new Date().toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short",
    timeZone: "Asia/Tokyo",
  });
  const next =
    wake && !due
      ? "次回 " +
        new Date(wake).toLocaleString("ja-JP", {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
  return (
    <div id="home" className="mx-auto w-full max-w-[calc(var(--container-page)+3rem)] px-6 pt-[clamp(1.5rem,7dvh,4.5rem)] pb-8">
      <h1 className="sr-only">今日の復習</h1>
      <section className="flex flex-wrap items-center gap-x-8 gap-y-8">
        <strong
          id="remaining"
          className={
            "font-card leading-[0.9] font-light tracking-[-0.04em] text-oak tabular-nums " +
            (due >= 1000 ? "text-[clamp(4rem,14vw,7rem)]" : "text-[clamp(6rem,22vw,10.5rem)]")
          }
        >
          {!card && error ? "—" : <RollingNumber value={card?.due} reserve="000" />}
        </strong>
        <div className="flex min-w-0 grow basis-49 flex-col items-start gap-1">
          <div className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-lg font-semibold">枚 残り</span>
            {next && <span className="text-sm text-subtle">{next}</span>}
          </div>
          <span className="text-sm whitespace-nowrap text-subtle" aria-live="polite">
            {date}
            {card ? (
              " · " + reviewed.toLocaleString() + " / " + (reviewed + due).toLocaleString() + " 済み"
            ) : (
              !error && <> · <Placeholder text="000 / 000 済み" /></>
            )}
          </span>
          <Button id="start" className="mt-4" variant="default" size="lg" onClick={start} disabled={busy}>
            {card && !due ? emptyAction : reviewed ? "復習を続ける" : "復習を始める"}
            <ArrowRightIcon size={19} weight="bold" />
          </Button>
        </div>
        {week}
      </section>
      {children}
    </div>
  );
}
