import { lazy, Suspense, type ReactNode } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { Button, LoadingRows } from "../../ui.tsx";

const Expressions = lazy(() => import("./expressions.tsx"));
const Dictionary = lazy(() => import("./dictionary.tsx"));

export function LanguagePage({
  view,
  change,
  children,
  session,
  clean,
}: {
  view: string | undefined;
  change: (view: string) => void;
  children: ReactNode;
  session: string;
  clean: (text: string) => string;
}) {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[calc(var(--container-page)+3rem)] flex-1 flex-col px-4 pt-4 pb-3 sm:px-6 sm:pt-10 compact:pt-0">
      {view && (
        <div className="flex items-center gap-3 pb-3">
          <Button size="icon" aria-label="ことばに戻る" onClick={() => change("")}>
            <CaretLeftIcon size={18} />
          </Button>
          <h1 className="text-lg font-semibold">{view === "expressions" ? "言えなかった表現" : "辞書"}</h1>
        </div>
      )}
      <div key={view} className="ui-enter -mx-1 min-h-0 flex-1 overflow-auto px-1 pb-1">
        {view === "expressions" ? (
          <Suspense fallback={<LoadingRows />}>
            <Expressions />
          </Suspense>
        ) : view === "dictionary" ? (
          <Suspense fallback={<LoadingRows />}>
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
