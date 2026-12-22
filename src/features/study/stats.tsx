import type { ReactNode } from "react";
import { Placeholder } from "../../ui.tsx";
import { useQuery } from "@tanstack/react-query";
import { statsQuery, type Today } from "./queries.ts";

export default function Stats({ card, busy, loading }: { card: Today | undefined; busy: boolean; loading: ReactNode }) {
  const { data: days, error } = useQuery({ ...statsQuery, enabled: !busy });
  if (!days) return error ? <p>統計を読み込めませんでした。</p> : loading;
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const again = days.reduce((sum, d) => sum + d.again, 0);
  const peak = Math.max(1, ...days.map((d) => d.total));
  const today = days.at(-1);
  const elapsed = days.reduce((sum, d) => sum + d.elapsed, 0);
  const timed = days.reduce((sum, d) => sum + d.timed, 0);
  const average = (ms: number, count: number) => (count ? (ms / count / 1000).toFixed(1) + "秒/枚" : "—");
  return (
    <>
      <div>
        {card ? <>今日の復習 {card.reviewed}回 · 残り{card.due}枚</> : <Placeholder text="今日の復習 000回 · 残り000枚" />}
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
        直近7日間 · {total}回{total ? " · 正答率 " + Math.round((100 * (total - again)) / total) + "%" : ""}
        {days.map((day) => (
          <div key={day.day}>
            {day.day}
            <span className="h-2 overflow-hidden rounded-full bg-track">
              <span
                className="block h-full rounded-full bg-oak"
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

const weekday = new Intl.DateTimeFormat("ja-JP", { weekday: "short", timeZone: "Asia/Tokyo" });

export function Week({ loading }: { loading: ReactNode }) {
  const { data: days, error } = useQuery(statsQuery);
  if (!days) return error ? <div className="h-29 w-51" /> : loading;
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const again = days.reduce((sum, d) => sum + d.again, 0);
  const elapsed = days.reduce((sum, d) => sum + d.elapsed, 0);
  const timed = days.reduce((sum, d) => sum + d.timed, 0);
  const peak = Math.max(1, ...days.map((d) => d.total));
  const now = Date.now();
  return (
    <div id="week" className="w-51 text-xs text-subtle">
      <div className="flex items-end gap-5">
        {days.map((day, i) => {
          const last = i === days.length - 1;
          return (
            <div key={day.day} className="flex w-3 flex-col items-center gap-2">
              <span className="flex h-16 items-end">
                <span
                  className={"w-1.5 rounded-full " + (last ? "bg-leaf" : "bg-oak-soft")}
                  style={{ height: Math.max(6, (day.total / peak) * 64) + "px" }}
                />
              </span>
              <span className={last ? "font-semibold text-ink" : ""}>
                {weekday.format(now - (days.length - 1 - i) * 86400000)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 whitespace-nowrap tabular-nums">
        <strong className="font-semibold text-ink">{total}</strong> 回
        {total > 0 && (
          <>
            {" · 正答率 "}
            <strong className="font-semibold text-ink">{Math.round((100 * (total - again)) / total)}%</strong>
          </>
        )}
        {timed > 0 && (
          <>
            {" · "}
            <strong className="font-semibold text-ink">{(elapsed / timed / 1000).toFixed(1)}</strong> 秒/枚
          </>
        )}
      </p>
    </div>
  );
}
