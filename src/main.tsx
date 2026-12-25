import { queueLookups, startLookupSync } from "./lookup-queue.ts";
import { api, type MarkWord, type WordDetail } from "./contracts.ts";
import { Dialog, Loading, useSearchQuery } from "./ui.tsx";
import { WordProvider } from "./words.tsx";
import { Activity, lazy, Suspense, useEffect, useCallback, useEffectEvent, createContext, useContext, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useBlocker,
  useRouterState,
} from "@tanstack/react-router";
import type { Movie } from "./features/mining/index.ts";
import { useYoutube, YoutubeAccount, UpdateButton, YoutubeTools } from "./features/desktop/index.ts";
import { Celebration, DeletedLoading, GeneratedLoading, HomePanel, Login, Lookup, Menu, Navigation, RecentLoading, StatsLoading, VideosLoading, Week } from "./features/controls/index.ts";
import { Review, cleanText, listenForShake, prepareAudio, requestShake, pronounce, silence } from "./features/flashcards/index.ts";
import { PitchPage } from "./features/pitch/index.ts";
import {
  createCard,
  undoCreation,
  mediaQuery,
  loadRecentCards,
  loadGenerated,
  loadDeleted,
  loadStats,
  statsQuery,
  useStudy,
} from "./features/study/index.ts";
import { loadVideos } from "./features/suggestions/index.ts";
import {
  DictionaryView,
  findWord,
  LanguagePage,
  lookupHistory,
  type Hit,
  previewMark,
  readSentence,
  refineLines,
  splitLines,
  useCaptionAnnotator,
  useSettledAnnotator,
  progressQuery,
  Words,
  wordsQuery,
} from "./features/vocabulary/index.ts";

const theme = localStorage.getItem("theme");
if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);

const canMine = !!window.kotoba;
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
const GeneratedCards = lazy(loadGenerated);
const DeletedCards = lazy(loadDeleted);
const RecentCards = lazy(loadRecentCards);
const Videos = lazy(loadVideos);
const Mining = lazy(() => import("./features/mining/index.ts"));
const Links = lazy(() => import("./features/mining/index.ts").then(({ Links }) => ({ default: Links })));
const mining = createRoute({ getParentRoute: () => root, path: "/mine", component: Mine });
const words = createRoute({
  getParentRoute: () => root,
  path: "/words",
  validateSearch: ({ tab }) => ({
    tab: tab === "expressions" || tab === "dictionary" ? tab : undefined,
  }),
  component: Language,
});
const pitch = createRoute({ getParentRoute: () => root, path: "/pitch", component: Pitch });
const router = createRouter({
  routeTree: root.addChildren([home, review, mining, words, pitch]),
  defaultPendingMs: 0,
  defaultViewTransition: true,
});
const staged = (loading: ReactNode, render: (loading: ReactNode) => ReactNode) => <Suspense fallback={loading}>{render(loading)}</Suspense>;
const recentCards = staged(<RecentLoading />, (loading) => <RecentCards loading={loading} />);
const StudyContext = createContext<ReturnType<typeof useShell> | null>(null);

function usePage() {
  const page = useContext(StudyContext);
  if (!page) throw new Error("画面を開けませんでした。");
  return page;
}

const session = crypto.randomUUID();
const showMiner = () => {
  if (router.state.location.pathname !== "/mine") void router.navigate({ to: "/mine" });
};
function useShell() {
  const reviewing = useRouterState({ select: (s) => s.location.pathname === "/review" });
  const study = useStudy(reviewing);
  const youtube = useYoutube(showMiner);
  const [dialog, open] = useState<"words" | "statistics" | "generated" | "deleted">();
  const [search, setSearch] = useState("");
  const [query, ask] = useSearchQuery();
  const [dictionary, showDictionary] = useState<{ id: string; term: string; hit?: Hit; watching?: boolean | undefined }>();
  const [movie, setMovie] = useState<Movie>();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const watching = !!movie && pathname === "/mine" && !youtube.page && !dictionary?.watching;
  const [word, select] = useState<{ id: string; detail: WordDetail; anchor: HTMLElement; range?: Range | undefined }>();
  const lookups = useRef(0);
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
    if (kind === "lookup") {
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
  async function record(kind: string, data: object) {
    const event = { ...data, id: crypto.randomUUID(), session, kind, at: Date.now() };
    const saved = await fetch(api.events, { method: "POST", keepalive: true, body: JSON.stringify([event]) }).catch(() => undefined);
    if (!saved?.ok) await queueLookups([event]).catch(() => undefined);
    void client.invalidateQueries({ queryKey: statsQuery.queryKey });
  }
  function track(kind: string, detail: WordDetail) {
    const [surface, reading, accent, , , base] = detail;
    observe(kind, { surface, reading, accent, lemma: base || surface });
  }
  function lookup(detail: WordDetail, anchor: HTMLElement, range?: Range) {
    if (reviewing && !dialog && dictionary === undefined) lookups.current++;
    const term = detail[5] || detail[0] || "";
    void (detail[1] ? Promise.resolve(null) : findWord(term).catch(() => null))
      .then((found) => track("lookup", found ? [detail[0] ?? "", found.reading, ...detail.slice(2)] : detail));
    const id = crypto.randomUUID();
    const nested = anchor.closest('[data-slot="word-popover"]');
    select((current) => nested && current ? { ...current, id, detail } : { id, detail, anchor, range });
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

  function find(text: string) {
    setSearch(text);
    ask(text);
  }
  function clear() {
    setSearch("");
    ask("", true);
  }
  async function go(to: string) {
    await router.navigate({ to });
    if (router.state.location.pathname !== to) return;
    dismiss();
    open(undefined);
    showDictionary(undefined);
    find("");
    youtube.leave();
  }
  function play(next?: Movie) {
    if (movie && movie.file !== next?.file) movie.file.close();
    setMovie(next);
    if (next) void go("/mine");
  }
  const left = useCallback((time: number) => setMovie((current) => current && { ...current, time }), []);
  async function save(draft: Parameters<typeof createCard>[0]) {
    const result = await createCard(draft);
    if (result.added) cardsChanged();
    return result;
  }
  async function removeCreation(receipt: string, source?: string) {
    const removed = await undoCreation(receipt, source);
    if (removed) cardsChanged();
    return removed;
  }
  const onTab = useEffectEvent((event: Event) => {
    if (event instanceof CustomEvent && typeof event.detail === "string") void go(event.detail);
  });
  const onDictionary = useEffectEvent((event: Event) => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== "string") return;
    dismiss();
    showDictionary({ id: crypto.randomUUID(), term: event.detail, watching: true });
  });
  function closeDictionary() {
    showDictionary(undefined);
    if (dictionary?.watching) youtube.open();
  }
  function cardsChanged() {
    study.refresh();
    if (!client.isMutating({ mutationKey: ["word-mark"] })) void client.invalidateQueries({ queryKey: wordsQuery.queryKey });
  }
  const onCreation = useEffectEvent(cardsChanged);
  useEffect(function listenForStudyChanges() {
    const refresh = () => onCreation();
    const tab = (event: Event) => onTab(event);
    const define = (event: Event) => onDictionary(event);
    window.addEventListener("kotoba-word-marked", refreshWords);
    window.addEventListener("kotoba-card-created", refresh);
    window.addEventListener("kotoba-tab", tab);
    window.addEventListener("kotoba-dictionary", define);
    return () => {
      window.removeEventListener("kotoba-word-marked", refreshWords);
      window.removeEventListener("kotoba-card-created", refresh);
      window.removeEventListener("kotoba-tab", tab);
      window.removeEventListener("kotoba-dictionary", define);
    };
  }, []);

  const actions = {
    track,
    examples: (term: string, reading: string) => {
      const exclude = reviewing ? study.card?.id : undefined;
      return client.fetchQuery({
        queryKey: ["examples", term, reading, exclude],
        queryFn: async () => {
          const result = await lookupHistory({ term, reading, exclude });
          return { ...result, examples: result.examples.map((e) => ({ sentence: cleanText(e.sentence) })) };
        },
      });
    },
    dictionary: (term: string) => {
      dismiss();
      showDictionary((current) => ({ id: crypto.randomUUID(), term, watching: current?.watching }));
    },
    stats: () => open("statistics"),
    generated: () => open("generated"),
    deleted: () => open("deleted"),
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
    query,
    find,
    clear,
    youtube,
    go,
    dictionary,
    showDictionary,
    closeDictionary,
    observe,
    record,
    study,
    movie,
    watching,
    play,
    left,
    save,
    removeCreation,
    dialog,
    open,
    word,
    lookup,
    lookups,
    dismiss,
    release,
    actions,
    reviewing,
  };
}

function Shell() {
  const page = useShell();
  const { dialog, open, word, dismiss, release, actions, study, reviewing, youtube } = page;
  const listing = useRouterState({ select: ({ location }) => location.pathname === "/words" && !location.search.tab });
  useBlocker({
    shouldBlockFn: () =>
      !!document.querySelector("article.editing, #editor, #mining[aria-busy=true]") || study.saving,
    enableBeforeUnload: study.busy,
  });
  const close = () => {
    dismiss();
    open(undefined);
  };
  return (
    <StudyContext.Provider value={page}>
    <WordProvider open={page.lookup} read={readSentence} find={findWord}>
      {youtube.marker}
      <main
        data-watching={page.watching ? "" : undefined}
        className={
          "relative mx-auto flex h-dvh flex-col items-center overflow-y-auto bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] " +
          (reviewing
            ? "max-w-230"
            : "pb-[env(safe-area-inset-bottom)]")
        }
      >
        <p
          role="status"
          id="notice"
          className="ui-enter absolute top-16 z-10 rounded-full bg-surface px-4 py-2 text-center text-sm text-ink empty:hidden"
        >
          {study.error}
        </p>
        {!reviewing && !page.watching && (
          <Navigation
            text={page.search}
            placeholder={listing ? "単語帳を検索" : "単語・文"}
            leave={() => {
              page.find("");
              youtube.leave();
            }}
            center={youtube.page?.account ? <YoutubeAccount page={youtube.page} /> : undefined}
            search={(text) => {
              page.find(text);
              if (youtube.page) youtube.leave();
              if (router.state.location.pathname !== "/words" || router.state.location.search.tab)
                void router.navigate({ to: "/words", search: { tab: undefined } });
            }}
          >
            <UpdateButton />
            {youtube.page ? <YoutubeTools page={youtube.page} /> : <Menu actions={actions} />}
          </Navigation>
        )}
        <Outlet />
        {page.movie && <Watch movie={page.movie} />}
      </main>
      {dialog && (
        <Dialog id={dialog} close={close}>
          {dialog === "statistics"
            ? staged(<StatsLoading />, (loading) => <Stats card={study.card} busy={study.busy} loading={loading} />)
            : dialog === "generated"
              ? staged(<GeneratedLoading />, (loading) => <GeneratedCards play={actions.pronounce} refresh={study.refresh} loading={loading} />)
              : dialog === "deleted"
                ? staged(<DeletedLoading />, (loading) => <DeletedCards clean={cleanText} refresh={study.refresh} loading={loading} />)
                : <Vocabulary />}
        </Dialog>
      )}
      {page.dictionary !== undefined && (
        <Dialog id="dictionary" close={page.closeDictionary}>
          <DictionaryView
            key={page.dictionary.id}
            card={reviewing && !dialog ? study.card?.id : undefined}
            initial={page.dictionary.term}
            initialHit={page.dictionary.hit}
            session={session}
            clean={cleanText}
            source={reviewing && !dialog ? "review" : "vocabulary"}
          />
        </Dialog>
      )}
      {word && (
        <Lookup
          key={word.id}
          detail={word.detail}
          anchor={word.anchor}
          range={word.range}
          actions={actions}
          container={word.anchor.closest<HTMLElement>('[role="dialog"]') ?? document.body}
          dismiss={() => release(word)}
        />
      )}
    </WordProvider>
    </StudyContext.Provider>
  );
}

function Vocabulary({ browse }: { browse?: (view: string) => void }) {
  const { showDictionary, lookup, actions, query, search } = usePage();
  return (
    <Words
      browse={browse}
      {...(browse ? { query, everywhere: !!search } : {})}
      openEntry={(term, hit) => showDictionary({ id: crypto.randomUUID(), term, hit })}
      lookup={lookup}
      play={actions.pronounce}
      stop={silence}
      session={session}
      clean={cleanText}
    />
  );
}

function Language() {
  const { dismiss, clear } = usePage();
  const { tab } = words.useSearch();
  async function change(next: string) {
    dismiss();
    await router.navigate({
      to: "/words",
      search: { tab: next === "expressions" || next === "dictionary" ? next : undefined },
    });
    if (next === "expressions") clear();
  }
  return (
    <LanguagePage view={tab} change={change} session={session} clean={cleanText}>
      <Vocabulary browse={change} />
    </LanguagePage>
  );
}

function Pitch() {
  const { actions, record } = usePage();
  return (
    <PitchPage
      play={actions.pronounce}
      stop={silence}
      prepare={(clip) => void client.prefetchQuery(mediaQuery(clip))}
      record={record}
    />
  );
}

async function refreshWords() {
  await Promise.all([wordsQuery, progressQuery].map(query => client.invalidateQueries({ queryKey: query.queryKey })));
}

const markWord: MarkWord = {
  preview: mark => previewMark(client, mark),
  async save(mark) {
    const result = await fetch(api.wordChoice, { method: "POST", body: JSON.stringify(mark) });
    if (!result.ok) throw new Error(result.status === 409 ? "読みを確認してください。" : "保存できませんでした。");
  },
  refresh: () => void refreshWords(),
};

function Mine() {
  const { watching } = usePage();
  if (!canMine) return <Navigate to="/" replace />;
  return watching ? null : <Home />;
}

function Watch({ movie }: { movie: Movie }) {
  const { actions, go, left, play, removeCreation, save, watching } = usePage();
  const annotate = useCaptionAnnotator();
  return (
    <Activity mode={watching ? "visible" : "hidden"}>
      <Suspense fallback={null}>
        <Mining
          key={movie.file.info.id}
          movie={movie}
          play={play}
          leave={() => void go("/")}
          left={left}
          annotate={annotate}
          split={splitLines}
          refine={refineLines}
          markWord={markWord}
          dictionary={actions.dictionary}
          save={save}
          undo={removeCreation}
        />
      </Suspense>
    </Activity>
  );
}

const linksLoading = (
  <Loading className="mt-10 flex flex-wrap gap-3">
    {["w-32", "w-40", "w-52"].map((width) => <span key={width} className={"skeleton h-11 rounded-full " + width} />)}
  </Loading>
);

function Home() {
  const {
    go,
    movie,
    play,
    save,
    removeCreation,
    youtube,
    study: { card, refresh, busy, error, celebrated },
  } = usePage();
  const week = useQuery(statsQuery);
  const annotate = useSettledAnnotator();
  function watch(id: string) {
    const link = "https://www.youtube.com/watch?v=" + id;
    if (canMine) youtube.open(link);
    else window.open(link, "_blank", "noopener");
  }
  const lists = <>
    {staged(<VideosLoading />, (loading) => <Videos annotate={annotate} watch={watch} loading={loading} />)}
    {recentCards}
  </>;
  function start() {
    if (card?.due === 0) {
      if (canMine) youtube.open();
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
      emptyAction={canMine ? "YouTubeを見る" : "復習リストを更新"}
      week={<Week days={week.data} failed={!week.data && week.isError} />}
    >
      {canMine ? (
        <Suspense fallback={<>{linksLoading}{lists}</>}>
          <Links
            youtube={() => youtube.open()}
            resume={youtube.resume}
            progress={youtube.progress}
            movie={movie}
            reopen={() => void go("/mine")}
            play={play}
            save={save}
            undo={removeCreation}
          >
            {lists}
          </Links>
        </Suspense>
      ) : lists}
      {card?.celebrate && <Celebration close={() => void celebrated()} />}
    </HomePanel>
  );
}

function Study() {
  const { study, lookups, observe, actions, open } = usePage();
  const { card, last, undo } = study;
  const view = card?.id + "-" + card?.revision + "-" + actions.wordFirst;
  const [first, arrive] = useState<string>();
  if (!study.loading && !first) arrive(view);
  const back = () => {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/", replace: true });
  };
  return (
    <>
    <Review
      key={study.loading ? "pending" : view}
      arriving={first === view}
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
      saving={study.saving}
      canEdit={!study.busy}
      canUndo={!!last}
      observe={observe}
      grade={(index, ms, data) => study.grade(index, ms, { ...data, session })}
      remove={card?.note && card.id.startsWith("gen-") ? study.remove : undefined}
      discard={study.discard}
      undo={undo}
      back={back}
      edit={study.edit}
      lookups={lookups}
    >
      {edit => <Menu actions={actions} review={{ edit, dictionary: () => actions.dictionary(""), words: () => open("words") }} />}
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
          <DictionaryView session={session} clean={cleanText} source="offline" />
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
