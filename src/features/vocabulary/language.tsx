import { lazy, Suspense, type ReactNode } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { Button } from "../../ui.tsx";
import { DictionaryLoading, ExpressionsLoading } from "./loading.tsx";

const Expressions = lazy(() => import("./expressions.tsx"));
const Dictionary = lazy(() => import("./dictionary.tsx"));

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
      {view === "dictionary" && (
        <div className="flex items-center gap-3 pb-3">
          <Button size="icon" aria-label="単語帳に戻る" onClick={() => change("")}>
            <CaretLeftIcon size={18} />
          </Button>
          <h1 className="text-lg font-semibold">辞書</h1>
        </div>
      )}
      <div key={view} className="ui-enter -mx-1 min-h-0 flex-1 overflow-auto px-1 pb-1">
        {view === "expressions" ? (
          <Suspense fallback={<ExpressionsLoading />}>
            <Expressions leave={() => change("")} lookup={lookup} />
          </Suspense>
        ) : view === "dictionary" ? (
          <Suspense fallback={<DictionaryLoading />}>
            <Dictionary
              card={undefined}
              initial=""
              initialHit={undefined}
              session={session}
              clean={clean}
              source="vocabulary"
            />
          </Suspense>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
