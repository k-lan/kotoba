import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { Loading, LoadingRows, Placeholder } from "../../ui.tsx";

export const dictionaryTabs = ["検索履歴", "最近見た単語", "回数順", "単語一覧"];
export const wordRow =
  "min-h-16 min-w-0 flex-1 flex-col items-stretch justify-center gap-1 px-1 py-3 sm:min-h-[76px] sm:flex-row sm:items-center sm:gap-5";
export const wordTitle = "flex min-w-0 items-baseline gap-2 sm:w-1/4 sm:flex-col sm:gap-0";
export const wordExample = "min-w-0 truncate font-card text-sm text-subtle sm:flex-1 sm:text-base sm:text-ink";
export const wordSource = "hidden w-28 truncate text-sm text-subtle md:block";

export function TermText({ word, reading, meaning, className = "" }: { word: string; reading: string; meaning: string; className?: string }) {
  return (
    <span className="block min-w-0 flex-1 text-left">
      <span className={"font-card text-lg " + className}>{word}</span>
      {reading !== word && <span className="ml-2 text-sm text-subtle">{reading}</span>}
      <span className="block text-sm text-subtle" lang="en">{meaning}</span>
    </span>
  );
}

export function WordsLoading() {
  return (
    <Loading className="divide-y divide-ink/10">
      {["確認", "食べる", "準備", "暖かい", "経験", "説明", "届く", "厚い"].map((word) => (
        <div key={word} className="flex items-center gap-1">
          <div className={"flex " + wordRow}>
            <span className={wordTitle}>
              <span className="font-card text-xl font-semibold sm:text-2xl"><Placeholder text={word} /></span>
              <span className="text-sm"><Placeholder text="かくにん" /></span>
            </span>
            <span className={wordExample}><Placeholder text="もう一度お願いします。" /></span>
            <span className={wordSource}><Placeholder text="YouTube" /></span>
          </div>
          <span className="mr-9 pl-2 text-xs"><Placeholder text="習得済み" /></span>
        </div>
      ))}
    </Loading>
  );
}

export function NotesLoading() {
  return (
    <Loading className="divide-y divide-ink/10">
      {["It might rain later today.", "I was about to leave.", "That reminds me of home."].map((text) => (
    <div key={text}>
      <div className="flex min-h-12 items-center gap-3 px-1 py-2">
        <span className="min-w-0 flex-1 truncate"><Placeholder text={text} /></span>
        <span className="text-xs"><Placeholder text="00月00日" /></span>
      </div>
    </div>
      ))}
    </Loading>
  );
}

export function ExpressionsLoading() {
  return (
    <Loading>
      <div className="flex items-center gap-3 pb-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface"><CaretLeftIcon size={18} /></span>
        <span className="text-lg leading-5.5 font-semibold">言えなかった表現</span>
      </div>
      <div className="flex items-center gap-1 pb-3 text-sm text-subtle">
        {["リスト", "練習候補"].map((title) => (
          <span key={title} className="flex min-h-9 items-center gap-1.5 px-3.5">{title} <Placeholder text="0" /></span>
        ))}
      </div>
      <div className="mb-2 h-11 rounded-full bg-surface" />
      <div className="divide-y divide-ink/10">
        {["It might rain later today.", "I was about to leave.", "That reminds me of home.", "I should have told you."].map((text) => (
          <div key={text}>
            <div className="flex items-start gap-4 px-2 py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium"><Placeholder text={text} /></span>
                <span className="mt-1 block truncate font-card"><Placeholder text="雨が降るかもしれない。" /></span>
              </span>
              <span className="pt-0.5 text-xs"><Placeholder text="00月00日" /></span>
            </div>
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function DictionaryLoading() {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center rounded-full bg-surface px-4 text-oak">
        <MagnifyingGlassIcon size={21} />
      </div>
      <div className="mt-2 -ml-1 min-h-0 flex-1 overflow-hidden px-1 [scrollbar-gutter:stable]">
        <div className="flex flex-wrap items-center gap-1.5 py-2">
          <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-subtle">
            {dictionaryTabs.map((title) => <span key={title} className="flex min-h-10 items-center px-3">{title}</span>)}
          </div>
          <span className="ml-auto min-w-16 text-right text-xs"><Placeholder text="0件" /></span>
        </div>
        <LoadingRows />
      </div>
    </div>
  );
}

export function EntryLoading() {
  return (
    <Loading className="my-4 grid gap-2 rounded-panel bg-surface p-4 text-sm">
      <div>
        <div className="flex justify-between"><Placeholder text="聞き取り" /><Placeholder text="正解 0 / 0" /></div>
        <p className="mt-1 text-xs"><Placeholder text="平均　表示まで 0.0秒　評価まで 0.0秒" /></p>
      </div>
      <p className="text-xs"><Placeholder text="聞き取り · 推定想起率 00%" /></p>
      <p className="text-xs"><Placeholder text="用例 0　参照 0回　辞書 0回　遭遇 0回" /></p>
    </Loading>
  );
}
