import { lazy, Suspense, type ReactNode } from "react";
import { LoadingRows, Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui.tsx";

const Expressions = lazy(() => import("./expressions.tsx"));
const Translator = lazy(() => import("./translator.tsx"));
const Dictionary = lazy(() => import("./dictionary.tsx"));

export function LanguageTabs({
  tab,
  change,
  children,
  session,
  clean,
}: {
  tab: string;
  change: (tab: string) => void;
  children: ReactNode;
  session: string;
  clean: (text: string) => string;
}) {
  return (
    <Tabs
      value={tab}
      activationMode="manual"
      onValueChange={change}
      className="mx-auto flex min-h-0 w-full max-w-[948px] flex-1 flex-col px-4 pt-4 pb-3 sm:px-6 sm:pt-10 compact:pt-0"
    >
      <TabsList
        aria-label="ことば"
        className="gap-3 rounded-none border-b border-white/15 bg-transparent p-0 sm:gap-8"
      >
        <TabsTrigger value="dictionary" id="openDictionary" className={sectionTab}>
          辞書
        </TabsTrigger>
        <TabsTrigger value="vocabulary" id="vocab" className={sectionTab}>
          単語帳
        </TabsTrigger>
        <TabsTrigger value="translate" className={sectionTab}>
          翻訳
        </TabsTrigger>
        <TabsTrigger value="expressions" className={sectionTab}>
          <span className="max-[420px]:hidden">言えなかった</span>表現
        </TabsTrigger>
      </TabsList>
      <TabsContent value="dictionary" className="ui-enter min-h-0 flex-1 overflow-auto pt-5 compact:pt-2">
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
      </TabsContent>
      <TabsContent value="vocabulary" className="ui-enter min-h-0 flex-1 overflow-auto pt-5 compact:pt-2">
        {children}
      </TabsContent>
      <TabsContent value="translate" className="ui-enter min-h-0 flex-1 overflow-auto pt-5 compact:pt-2">
        <Suspense fallback={<LoadingRows />}>
          <Translator />
        </Suspense>
      </TabsContent>
      <TabsContent value="expressions" className="ui-enter min-h-0 flex-1 overflow-auto pt-5 compact:pt-2">
        <Suspense fallback={<LoadingRows />}>
          <Expressions />
        </Suspense>
      </TabsContent>
    </Tabs>
  );
}

const sectionTab =
  "h-12 rounded-none border-b-2 border-transparent px-0 text-base max-[360px]:text-sm font-semibold hover:bg-transparent data-[state=active]:border-mint data-[state=active]:bg-transparent sm:h-14 compact:h-11 sm:text-lg";
