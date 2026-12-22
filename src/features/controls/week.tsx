import { Placeholder } from "../../ui.tsx";

type Day = { total: number; again: number; elapsed: number; timed: number };

const weekday = new Intl.DateTimeFormat("ja-JP", { weekday: "short", timeZone: "Asia/Tokyo" });
const strong = "font-semibold text-ink";

export function Week({ days, failed }: { days: Day[] | undefined; failed: boolean }) {
  const sum = (key: keyof Day) => days?.reduce((total, day) => total + day[key], 0) ?? 0;
  const [total, again, elapsed, timed] = [sum("total"), sum("again"), sum("elapsed"), sum("timed")];
  const peak = Math.max(1, ...(days?.map((day) => day.total) ?? []));
  const now = Date.now();
  return (
    <div id="week" className="w-51 text-xs text-subtle">
      <div className="flex items-end gap-5">
        {Array.from({ length: 7 }, (_, i) => {
          const last = i === 6;
          return (
            <div key={i} className="flex w-3 flex-col items-center gap-2">
              <span className="flex h-16 items-end">
                <span
                  className={"bar w-1.5 rounded-full " + (!days ? "bg-ink/10" : last ? "bg-leaf" : "bg-oak-soft")}
                  style={{ height: Math.max(6, ((days?.[i]?.total ?? 0) / peak) * 64), transitionDelay: i * 40 + "ms" }}
                />
              </span>
              <span className={last ? strong : ""}>{weekday.format(now - (6 - i) * 86400000)}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 min-h-4 whitespace-nowrap tabular-nums">
        {!failed && (
          <Placeholder text="000 回 · 正答率 00% · 0.0 秒/枚" pending={!days}>
            <strong className={strong}>{total}</strong> 回
            {total > 0 && <> · 正答率 <strong className={strong}>{Math.round((100 * (total - again)) / total)}%</strong></>}
            {timed > 0 && <> · <strong className={strong}>{(elapsed / timed / 1000).toFixed(1)}</strong> 秒/枚</>}
          </Placeholder>
        )}
      </p>
    </div>
  );
}
