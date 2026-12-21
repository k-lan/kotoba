import { LoadingRows } from "../../ui.tsx";
import { useQuery } from "@tanstack/react-query";
import { statsQuery, type Today } from "./queries.ts";

export default function Stats({ card, busy }: { card: Today | undefined; busy: boolean }) {
  const { data: days, error } = useQuery({ ...statsQuery, enabled: !busy });
  if (!days) return error ? <p>統計を読み込めませんでした。</p> : <LoadingRows />;
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const again = days.reduce((sum, d) => sum + d.again, 0);
  const peak = Math.max(1, ...days.map((d) => d.total));
  const today = days.at(-1);
  const elapsed = days.reduce((sum, d) => sum + d.elapsed, 0);
  const timed = days.reduce((sum, d) => sum + d.timed, 0);
  const average = (ms: number, count: number) => (count ? (ms / count / 1000).toFixed(1) + "秒/枚" : "—");
  return (
    <>
      {card && (
        <div>
          今日の復習 {card.reviewed}回 · 残り{card.due}枚
        </div>
      )}
      <div
        className="ui-enter mt-5 [&>div]:mt-3 [&>div]:grid [&>div]:grid-cols-[52px_1fr_44px] [&>div]:items-center [&>div]:gap-2 [&>div]:text-right [&>div]:tabular-nums"
        id="week"
        role="status"
      >
        <section className="mb-5 grid grid-cols-2 gap-3">
          {["今日", "直近7日間"].map((label, i) => (
            <div key={label} className="rounded-2xl bg-white/5 p-3 text-xs text-neutral-400">
              {label}
              <strong className="mt-1 block text-lg font-medium text-emerald-200 tabular-nums">
                {i ? average(elapsed, timed) : average(today?.elapsed ?? 0, today?.timed ?? 0)}
              </strong>
            </div>
          ))}
        </section>
        直近7日間 · {total}回{total ? " · 正答率 " + Math.round((100 * (total - again)) / total) + "%" : ""}
        {days.map((day) => (
          <div key={day.day}>
            {day.day}
            <span className="h-2 overflow-hidden rounded-full bg-white/10">
              <span
                className="block h-full rounded-full bg-emerald-200"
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
