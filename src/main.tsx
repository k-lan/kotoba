import { queueLookups, startLookupSync } from "./lookup-queue.ts";
import { api } from "./contracts.ts";
import { lazy, Suspense, useEffect, useEffectEvent, createContext, useContext, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useBlocker,
  useRouterState,
} from "@tanstack/react-router";
import { BookOpenIcon } from "@phosphor-icons/react/BookOpen";
import { DesktopBar } from "./features/desktop/index.ts";
import { Button, LoadingRows } from "./ui.tsx";
import { Dialog, HomePanel, Login, Lookup, Menu, Navigation } from "./features/controls/index.ts";
import { Review, cleanText, listenForShake, prepareAudio, requestShake, pronounce, silence } from "./features/flashcards/index.ts";
import {
  createCard,
  undoCreation,
  interval,
  mediaQuery,
  loadRecentCards,
  loadStats,
  statsQuery,
  useStudy,
  loadWeek,
} from "./features/study/index.ts";
import {
  loadDictionary,
  LanguagePage,
  type Hit,
  useCaptionAnnotator,
  progressQuery,
  Words,
  wordsQuery,
} from "./features/vocabulary/index.ts";

const theme = localStorage.getItem("theme");
if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false, networkMode: "always" },
  },
});
const root = createRootRoute({ component: Shell });
const home = createRoute({ getParentRoute: () => root, path: "/", component: Home });
const review = createRoute({ getParentRoute: () => root, path: "/review", component: Study });
const Stats = lazy(loadStats);
const Week = lazy(loadWeek);
const Dictionary = lazy(loadDictionary);
const RecentCards = lazy(loadRecentCards);
const Mining = lazy(() => import("./features/mining/index.ts"));
const mining = createRoute({
  getParentRoute: () => root,
  path: "/mine",
  validateSearch: (search: Record<string, unknown>) => {
    const link = search["link"];
    return { link: typeof link === "string" ? link : undefined };
  },
  component: Mine,
});
const words = createRoute({
  getParentRoute: () => root,
  path: "/words",
  validateSearch: ({ tab }) => ({
    tab: tab === "expressions" || tab === "dictionary" ? tab : undefined,
  }),
  component: Language,
});
const router = createRouter({
  routeTree: root.addChildren([home, review, mining, words]),
  defaultPendingMs: 0,
});
const StudyContext = createContext<ReturnType<typeof useShell> | null>(null);

function usePage() {
  const page = useContext(StudyContext);
  if (!page) throw new Error("画面を開けませんでした。");
  return page;
}

const session = crypto.randomUUID();
function useShell() {
  const reviewing = useRouterState({ select: (s) => s.location.pathname === "/review" });
  const study = useStudy(reviewing);
  const [dialog, open] = useState<"words" | "statistics">();
  const [search, setSearch] = useState("");
  const [dictionary, showDictionary] = useState<{ term: string; hit?: Hit }>();
  const [word, select] = useState<{ detail: readonly string[]; anchor: HTMLElement }>();
  function observe(kind: string, data: object) {
    const card = reviewing && !dialog && dictionary === undefined ? study.card : undefined;
    const event = {
      ...data,
      id: crypto.randomUUID(),
      session,
      kind,
      at: Date.now(),
      card: card?.id,
      revision: card?.revision,
    };
    if (kind === "lookup" || kind === "dictionary") {
      void queueLookups([event]).catch(() => undefined);
      return;
    }
    void fetch(api.events, {
      method: "POST",
      priority: "low",
      keepalive: true,
      body: JSON.stringify([event]),
    }).catch(() => undefined);
  }
  function track(kind: string, detail: readonly string[], context?: string) {
    const [surface, reading, accent, , , base] = detail;
    observe(kind, { context, surface, reading, accent, lemma: base || surface });
  }
  function lookup(detail: readonly string[], anchor: HTMLElement, context?: string) {
    track("lookup", detail, context);
    select({ detail, anchor });
  }
  function dismiss() {
    silence();
    select(undefined);
  }
  function release(target: typeof word) {
    silence();
    select((current) => (current === target ? undefined : current));
  }
  const [wordFirst, setWordFirst] = useState(() => localStorage.getItem("reviewPrompt") === "word");
  const [enabled, toggle] = useState<boolean | null>(false);
  const onShake = useEffectEvent(() => {
    if (study.last && performance.now() - study.last.at < 15000 && !document.querySelector(".editing")) study.undo();
  });
  useEffect(function watchReviewMotion() {
    if (!enabled || !reviewing) return;
    return listenForShake(() => onShake());
  }, [enabled, reviewing]);

  const onCreation = useEffectEvent(study.refresh);
  useEffect(function listenForStudyChanges() {
    const refresh = () => onCreation();
    window.addEventListener("kotoba-word-marked", refreshWords);
    window.addEventListener("kotoba-card-created", refresh);
    return () => {
      window.removeEventListener("kotoba-word-marked", refreshWords);
      window.removeEventListener("kotoba-card-created", refresh);
    };
  }, []);

  const actions = {
    track,
    examples: (term: string, reading: string) => {
      const exclude = reviewing ? study.card?.id : undefined;
      return client.fetchQuery({
        queryKey: ["examples", term, reading, exclude],
        queryFn: async () => {
          const response = await fetch(api.word, {
            method: "POST",
            body: JSON.stringify({ term, reading, exclude }),
          });
          if (!response.ok) throw new Error();
          const result: {
            examples: { sentence: string }[];
            history: { skill: string; total: number; passed: number }[];
          } = await response.json();
          return { ...result, examples: result.examples.map((e) => ({ sentence: cleanText(e.sentence) })) };
        },
      });
    },
    dictionary: (term: string) => {
      dismiss();
      showDictionary({ term });
    },
    stats: () => open("statistics"),
    refresh: study.refresh,
    logout: study.logout,
    requestShake,
    pronounce: (name: string, report: (text: string) => void) =>
      pronounce(client.fetchQuery(mediaQuery(name)), report),
    enabled,
    toggle,
    wordFirst,
    switchPrompt: () => {
      localStorage.setItem("reviewPrompt", wordFirst ? "audio" : "word");
      setWordFirst(!wordFirst);
    },
  };
  return {
    search,
    setSearch,
    dictionary,
    showDictionary,
    observe,
    study,
    dialog,
    open,
    word,
    lookup,
    dismiss,
    release,
    actions,
    reviewing,
  };
}

function Shell() {
  const page = useShell();
  const { dialog, open, word, dismiss, release, actions, study, reviewing } = page;
  useBlocker({
    shouldBlockFn: () =>
      !!document.querySelector("article.editing, #editor[open], #mining[aria-busy=true]") || study.saving,
    enableBeforeUnload: study.busy,
  });
  const close = () => {
    dismiss();
    open(undefined);
  };
  return (
    <StudyContext.Provider value={page}>
      {window.kotoba && <DesktopBar />}
      <main
        className={
          "relative mx-auto flex h-dvh flex-col items-center overflow-y-auto bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] " +
          (reviewing
            ? "max-w-230"
            : "pb-[env(safe-area-inset-bottom)] has-[#workspace]:[&>#navigation]:hidden")
        }
      >
        <p
          role="status"
          id="notice"
          className="absolute top-16 z-10 rounded-full bg-surface px-4 py-2 text-center text-sm text-ink empty:hidden"
        >
          {study.error}
        </p>
        {!reviewing && (
          <Navigation
            text={page.search}
            leave={() => page.setSearch("")}
            search={(text) => {
              page.setSearch(text);
              if (router.state.location.pathname !== "/words" || router.state.location.search.tab)
                void router.navigate({ to: "/words", search: { tab: undefined } });
            }}
            submit={(text) => {
              if (!/(^|\/\/|\.)(youtube\.com|youtu\.be)\//i.test(text)) return;
              page.setSearch("");
              if (window.kotoba) window.kotoba.navigate("open", text.trim());
              else void router.navigate({ to: "/mine", search: { link: text.trim() } });
            }}
          >
            <Menu actions={actions} />
          </Navigation>
        )}
        <Outlet />
      </main>
      {dialog && (
        <Dialog id={dialog} title={dialog === "statistics" ? "統計" : "単語帳"} close={close}>
          {dialog === "statistics" ? (
            <Suspense fallback={<LoadingRows />}>
              <Stats card={study.card} busy={study.busy} />
            </Suspense>
          ) : (
            <Vocabulary />
          )}
        </Dialog>
      )}
      {page.dictionary !== undefined && (
        <Dialog id="dictionary" title="辞書" close={() => page.showDictionary(undefined)}>
          <Suspense fallback={<LoadingRows />}>
            <Dictionary
              card={reviewing && !dialog ? study.card?.id : undefined}
              initial={page.dictionary.term}
              initialHit={page.dictionary.hit}
              session={session}
              clean={cleanText}
              source={reviewing && !dialog ? "review" : "vocabulary"}
            />
          </Suspense>
        </Dialog>
      )}
      {word && (
        <Lookup
          key={JSON.stringify(word.detail)}
          detail={word.detail}
          anchor={word.anchor}
          actions={actions}
          container={word.anchor.closest("#words") ?? document.body}
          dismiss={() => release(word)}
        />
      )}
    </StudyContext.Provider>
  );
}

function Vocabulary({ browse }: { browse?: (view: string) => void }) {
  const { showDictionary, lookup, actions, search } = usePage();
  return (
    <Words
      browse={browse}
      {...(browse ? { query: search } : {})}
      openEntry={(term, hit) => showDictionary({ term, hit })}
      lookup={lookup}
      play={actions.pronounce}
      stop={silence}
      session={session}
      clean={cleanText}
    />
  );
}

function Language() {
  const { dismiss } = usePage();
  const { tab } = words.useSearch();
  function change(next: string) {
    dismiss();
    void router.navigate({
      to: "/words",
      search: { tab: next === "expressions" || next === "dictionary" ? next : undefined },
    });
  }
  return (
    <LanguagePage view={tab} change={change} session={session} clean={cleanText}>
      <Vocabulary browse={change} />
    </LanguagePage>
  );
}

function Tools() {
  const { actions, open } = usePage();
  return (
    <>
      <Button
        id="openDictionary"
        aria-label="辞書"
        className="gap-1.5 px-3 max-[420px]:size-11 max-[420px]:p-0"
        onClick={() => actions.dictionary("")}
      >
        <BookOpenIcon size={19} />
        <span className="max-[420px]:hidden">辞書</span>
      </Button>
      <Button className="px-3 max-[360px]:px-2" id="vocab" onClick={() => open("words")}>
        単語
      </Button>
      <Menu actions={actions} />
    </>
  );
}

async function refreshWords() {
  await Promise.all([wordsQuery, progressQuery].map(query => client.invalidateQueries({ queryKey: query.queryKey })));
}

function Mine() {
  const { study } = usePage();
  const { link } = mining.useSearch();
  const annotate = useCaptionAnnotator();
  return (
    <Suspense
      fallback={
        <div role="status" aria-label="読み込み中…" className="w-full px-4 sm:px-6">
          <div className="mx-auto grid max-w-page gap-3 pt-6 sm:grid-cols-2 sm:gap-5 sm:pt-14">
            <span className="skeleton min-h-28 rounded-panel sm:min-h-36" />
            <span className="skeleton min-h-28 rounded-panel sm:min-h-36" />
          </div>
        </div>
      }
    >
      <Mining
        {...(link ? { link } : {})}
        annotate={annotate}
        markWord={async mark => {
          const result = await fetch(api.wordChoice, { method: "POST", body: JSON.stringify(mark) });
          if (!result.ok) throw new Error(result.status === 409 ? "読みを確認してください。" : "保存できませんでした。");
          void refreshWords();
        }}
        save={async (draft) => {
          const result = await createCard(draft);
          if (result.added) study.refresh();
          return result;
        }}
        undo={async (receipt, source) => {
          const removed = await undoCreation(receipt, source);
          study.refresh();
          return removed;
        }}
      >
        <Suspense fallback={null}>
          <RecentCards />
        </Suspense>
      </Mining>
    </Suspense>
  );
}

function Home() {
  const {
    study: { card, refresh, busy, error },
  } = usePage();
  function start() {
    if (card?.due === 0) {
      if (window.kotoba) void router.navigate({ to: "/mine" });
      else refresh();
    } else {
      prepareAudio();
      void router.navigate({ to: "/review" });
    }
  }
  return (
    <HomePanel
      card={card}
      busy={busy}
      error={error}
      start={start}
      emptyAction={window.kotoba ? "例文を追加" : "復習リストを更新"}
      week={
        <Suspense fallback={<div className="h-[104px] w-[220px]" />}>
          <Week />
        </Suspense>
      }
    >
      <Suspense fallback={null}>
        <RecentCards />
      </Suspense>
    </HomePanel>
  );
}

function Study() {
  const { study, lookup, observe, actions } = usePage();
  const { card, last, undo } = study;
  const back = () => {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/", replace: true });
  };
  return (
    <>
    <Review
      key={study.loading ? "pending" : card?.id + "-" + card?.revision + "-" + actions.wordFirst}
      wordFirst={actions.wordFirst}
      audioPending={study.audioPending}
      loading={study.loading}
      note={study.loading ? undefined : card?.note}
      audio={study.audio}
      image={study.image}
      imagePending={study.imagePending}
      due={card?.due ?? 0}
      reviewed={card?.reviewed ?? 0}
      wake={card?.wake ?? null}
      intervals={card?.intervals?.map(interval) ?? []}
      saving={study.saving}
      canEdit={!study.busy}
      canUndo={!!last}
      observe={observe}
      grade={(index, ms, data) => study.grade(index, ms, { ...data, session })}
      undo={undo}
      back={back}
      edit={study.edit}
      lookup={lookup}
    >
      <Tools />
    </Review>
    {last && (last.rating === 0 || last.rating === 2) && performance.now() - last.at < 650 && (
      <svg key={last.at} className={last.rating === 2 ? "grade-feedback correct" : "grade-feedback"} viewBox="0 0 24 24" role="img"
        aria-label={last.rating === 2 ? "正解" : "もう一度"} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        {last.rating === 2 ? <path d="M4 12l5 5L20 6" className="stroke-leaf" /> : <path d="M6 6l12 12M18 6L6 18" className="stroke-danger" />}
      </svg>
    )}
    </>
  );
}

const app = document.getElementById("app");
if (!app) throw new Error("画面を開けませんでした。");
window.addEventListener("pagehide", silence);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
startLookupSync(() => {
  void client.invalidateQueries({ queryKey: ["learning", "dictionary"] });
  void client.invalidateQueries({ queryKey: ["learning", "profile"] });
});
const offline = document.documentElement.hasAttribute("data-offline");
if (!offline) {
  void client.prefetchQuery(wordsQuery).then(() => client.prefetchQuery(progressQuery));
  void client.prefetchQuery(statsQuery);
}
createRoot(app).render(
  <QueryClientProvider client={client}>
    {offline ? (
      <main className="mx-auto flex h-dvh max-w-3xl flex-col gap-3 px-4 py-4">
        <header className="flex items-center justify-between">
          <h1 className="font-medium">辞書</h1>
          <a href="/words" className="text-sm text-oak">アプリを再読み込み</a>
        </header>
        <div className="min-h-0 flex-1">
          <Suspense fallback={<LoadingRows />}>
            <Dictionary card={undefined} initial="" initialHit={undefined} session={session} clean={cleanText} source="offline" />
          </Suspense>
        </div>
      </main>
    ) : (
      <>
        {window.kotoba && <Login desktop={window.kotoba} />}
        <RouterProvider router={router} />
      </>
    )}
  </QueryClientProvider>,
);
