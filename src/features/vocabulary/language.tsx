import { lazy, Suspense, type ComponentProps, type ReactNode } from "react";
import { BackButton, Choices } from "../../ui.tsx";
import { Expressions } from "./expressions.tsx";
import { DictionaryLoading } from "./loading.tsx";

const Dictionary = lazy(() => import("./dictionary.tsx"));

const sections = [
  { id: "words", word: "単語" },
  { id: "expressions", word: "言えなかった表現" },
];

export function DictionaryView(props: ComponentProps<typeof Dictionary>) {
  return <Suspense fallback={<DictionaryLoading />}><Dictionary {...props} /></Suspense>;
}

export function LanguagePage({
  view,
  change,
  children,
  session,
  clean,
  lookup,
}: {
  view: string | undefined;
  change: (view: string) => void;
  children: ReactNode;
  session: string;
  clean: (text: string) => string;
  lookup: (detail: readonly string[], anchor: HTMLElement) => void;
}) {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[calc(var(--container-page)+3rem)] flex-1 flex-col px-4 pt-4 pb-3 sm:px-6 sm:pt-10 compact:pt-0">
      {view === "dictionary" ? (
        <div className="flex items-center gap-3 pb-3">
          <BackButton aria-label="単語帳に戻る" onClick={() => change("")} />
          <h1 className="text-lg font-semibold">辞書</h1>
        </div>
      ) : (
        <Choices
          label="表示"
          value={view ?? "words"}
          options={sections}
          className="-ml-2 gap-0 pb-3 sm:pb-5 compact:pb-1"
          itemClassName="text-lg font-semibold data-[state=on]:bg-transparent data-[state=on]:text-ink"
          onChange={change}
        />
      )}
      <div key={view} className="ui-enter -mx-2 min-h-0 flex-1">
        <div className="scroll-fade h-full overflow-auto px-2 pb-1">
        {view === "expressions" ? (
          <Expressions lookup={lookup} />
        ) : view === "dictionary" ? (
          <DictionaryView session={session} clean={clean} source="vocabulary" />
        ) : (
          children
        )}
        </div>
      </div>
    </div>
  );
}
