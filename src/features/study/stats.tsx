import type { ReactNode } from "react";
import { Crossfade, Placeholder } from "../../ui.tsx";
import { useQuery } from "@tanstack/react-query";
import { statsQuery, type Day, type Today } from "./queries.ts";

function summarize(days: Day[]) {
  const sum = (key: Exclude<keyof Day, "day">) => days.reduce((n, day) => n + day[key], 0);
  const total = sum("total");
  return {
    total,
    elapsed: sum("elapsed"),
    timed: sum("timed"),
    accuracy: Math.round((100 * (total - sum("again"))) / total) + "%",
    peak: Math.max(1, ...days.map((day) => day.total)),
  };
}

export default function Stats({ card, busy, loading }: { card: Today | undefined; busy: boolean; loading: ReactNode }) {
  const { data: days, error } = useQuery({ ...statsQuery, enabled: !busy });
  if (error && !days) return <p>統計を読み込めませんでした。</p>;
  return <Crossfade pending={!days} loading={loading}>{days && <Week card={card} days={days} />}</Crossfade>;
}

function Week({ card, days }: { card: Today | undefined; days: Day[] }) {
  const { total, elapsed, timed, accuracy, peak } = summarize(days);
  const today = days.at(-1);
  const average = (ms: number, count: number) => (count ? (ms / count / 1000).toFixed(1) + "秒/枚" : "—");
  return (
    <>
      <div>
        <Placeholder text="今日の復習 000回 · 残り000枚" pending={!card}>今日の復習 {card?.reviewed}回 · 残り{card?.due}枚</Placeholder>
      </div>
      <div
        className="mt-5 [&>div]:mt-3 [&>div]:grid [&>div]:grid-cols-[52px_1fr_44px] [&>div]:items-center [&>div]:gap-2 [&>div]:text-right [&>div]:tabular-nums"
        id="week"
        role="status"
      >
        <section className="mb-5 grid grid-cols-2 gap-3">
          {["今日", "直近7日間"].map((label, i) => (
            <div key={label} className="rounded-panel bg-surface p-3 text-xs text-subtle">
              {label}
              <strong className="mt-1 block text-lg font-card font-medium text-oak tabular-nums">
                {i ? average(elapsed, timed) : average(today?.elapsed ?? 0, today?.timed ?? 0)}
              </strong>
            </div>
          ))}
        </section>
        直近7日間 · {total}回{total ? " · 正答率 " + accuracy : ""}
        {days.map((day) => (
          <div key={day.day}>
            {day.day}
            <span className="h-2 overflow-hidden rounded-full bg-track">
              <span
                className="grow-bar block h-full rounded-full bg-oak"
                style={{ width: (day.total / peak) * 100 + "%" }}
              />
            </span>
            {day.total}
          </div>
        ))}
      </div>
    </>
  );
}
