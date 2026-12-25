import { Loading, Placeholder } from "../../ui.tsx";

export function RecentLoading() {
  return (
    <Loading className="mt-12 pb-6 sm:mt-16">
      <div className="mb-2 flex min-h-11 items-center text-sm text-subtle">最近追加したカード</div>
      <ul className="divide-y divide-ink/10">
        {["今日は雨が降っている。", "駅の付近に店が多い。", "この本はとても厚いです。"].map((text) => (
          <li key={text}>
            <div className="flex min-h-14 items-center gap-3 px-1 sm:gap-4">
              <span className="skeleton size-5 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-card text-lg"><Placeholder text={text} /></span>
              <span className="hidden w-28 text-sm sm:block"><Placeholder text="YouTube" /></span>
              <span className="w-11 text-right text-sm tabular-nums"><Placeholder text="00:00" /></span>
              <span className="size-4" />
            </div>
          </li>
        ))}
      </ul>
    </Loading>
  );
}

export function VideosLoading() {
  return (
    <Loading className="mt-12 sm:mt-16">
      <div className="mb-2 flex min-h-11 items-center text-sm text-subtle">おすすめの動画</div>
      <ul className="divide-y divide-ink/10">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 px-1 py-2.5 sm:gap-5">
            <span className="skeleton h-14 w-24 shrink-0 rounded-inner" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium"><Placeholder text="今日は雨が降っている。" /></span>
              <span className="block text-sm"><Placeholder text="アニメ・全12話" /></span>
            </span>
            <span className="text-right">
              <span className="block text-lg font-semibold"><Placeholder text="00%" /></span>
              <span className="block text-xs"><Placeholder text="ちょうどいい" /></span>
            </span>
          </li>
        ))}
      </ul>
    </Loading>
  );
}

export function StatsLoading() {
  return (
    <Loading>
      <div className="mb-6">
        <div className="mb-3 grid grid-cols-2 gap-3">
          {["今日の学習", "直近7日間の学習"].map((label) => (
            <div key={label} className="rounded-panel bg-surface p-3 text-xs text-subtle">
              {label}
              <strong className="mt-1 block font-card text-lg font-medium"><Placeholder text="00分" /></strong>
            </div>
          ))}
        </div>
        {["視聴", "復習", "採集", "辞書", "発音"].map((label) => (
          <div key={label} className="mt-3 grid grid-cols-[52px_1fr_84px] items-center gap-2 text-right tabular-nums">
            {label}
            <span className="h-2 rounded-full bg-track" />
            <span><Placeholder text="00分" /></span>
          </div>
        ))}
      </div>
      <div><Placeholder text="今日の復習 000回 · 残り000枚" /></div>
      <div className="mt-5">
        <div className="mb-5 grid grid-cols-2 gap-3">
          {["今日", "直近7日間"].map((label) => (
            <div key={label} className="rounded-panel bg-surface p-3 text-xs text-subtle">
              {label}
              <strong className="mt-1 block font-card text-lg font-medium"><Placeholder text="0.0秒/枚" /></strong>
            </div>
          ))}
        </div>
        <Placeholder text="直近7日間 · 000回 · 正答率 00%" />
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="mt-3 grid grid-cols-[52px_1fr_44px] items-center gap-2 text-right tabular-nums">
            <span><Placeholder text="00-00" /></span>
            <span className="h-2 rounded-full bg-track" />
            <span><Placeholder text="000" /></span>
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function GeneratedLoading() {
  return (
    <Loading className="grid gap-5">
      <div className="flex min-h-11 items-center justify-between gap-4">
        復習に加える
        <span className="skeleton h-6 w-10" />
      </div>
      <div className="grid gap-2">
        <div className="flex min-h-11 items-center justify-between gap-3 text-sm text-subtle">
          <span>待機中のカード <Placeholder text="00枚" /></span>
          <span className="skeleton h-9 w-24" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-start gap-2 rounded-panel bg-surface p-3">
            <span className="grid size-11 shrink-0 place-items-center"><span className="skeleton size-5" /></span>
            <div className="min-w-0 flex-1 pt-1.5">
              <p className="truncate font-card text-lg leading-snug"><Placeholder text="この本はとても厚い。" /></p>
              <p className="mt-1 font-card"><Placeholder text="厚い" /></p>
              <p className="text-sm whitespace-pre-line"><Placeholder text="あつい" />{"\n"}<Placeholder text="thick" />{"\n\n"}<Placeholder text="This book is thick." /></p>
            </div>
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function DeletedLoading() {
  return (
    <Loading className="grid gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-panel bg-surface p-3">
          <p className="truncate font-card text-lg leading-snug"><Placeholder text="この本はとても厚い。" /></p>
          <p className="mt-1 font-card"><Placeholder text="厚い" /></p>
          <p className="text-sm"><Placeholder text="2026/01/01に削除" /></p>
        </div>
      ))}
    </Loading>
  );
}
