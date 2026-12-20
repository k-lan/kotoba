import { lazy, Suspense, useMemo, createContext, useContext, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useBlocker,
  useRouterState,
} from "@tanstack/react-router";
import { ArrowRightIcon, BookOpenIcon, YoutubeLogoIcon } from "@phosphor-icons/react";
import { DesktopBar } from "./features/desktop/index.ts";
import { Button, Dialog, Lookup, Menu, Select } from "./features/controls/index.ts";
import { Review, cleanText, enableShake, pronounce, silence } from "./features/flashcards/index.ts";
import { createCard, undoCreation, interval, mediaQuery, statsQuery, useStudy } from "./features/study/index.ts";
import { loadDictionary, type Hit, annotator, progressQuery, Words, wordsQuery } from "./features/vocabulary/index.ts";

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false, networkMode: "always" },
  },
});
const root = createRootRoute({ component: Shell });
const home = createRoute({ getParentRoute: () => root, path: "/", component: Home });
const review = createRoute({ getParentRoute: () => root, path: "/review", component: Study });
const Dictionary = lazy(loadDictionary);
const Mining = lazy(() => import("./features/mining/index.ts"));
const mining = createRoute({ getParentRoute: () => root, path: "/mine", component: Mine });
const router = createRouter({ routeTree: root.addChildren([home, review, mining]), defaultPendingMs: 0 });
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
    void fetch("/api/events", {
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
  const [enabled, toggle] = useState<boolean | null>(false);
  const actions = {
    track,
    examples: (term: string, reading: string) => {
      const exclude = reviewing ? study.card?.id : undefined;
      return client.fetchQuery({
        queryKey: ["examples", term, reading, exclude],
        queryFn: async () => {
          const response = await fetch("/api/word", {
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
    shake,
    pronounce: (name: string, report: (text: string) => void) =>
      pronounce(client.fetchQuery(mediaQuery(name)), report),
    enabled,
    toggle,
  };
  return { dictionary, showDictionary, observe, study, dialog, open, word, lookup, dismiss, actions, reviewing };
}

const shake = enableShake(() => {
  if (location.pathname === "/review" && !document.querySelector(".editing"))
    window.dispatchEvent(new Event("review-undo"));
});

function Shell() {
  const page = useShell();
  const { dialog, open, word, lookup, dismiss, actions, study, reviewing } = page;
  useBlocker({
    shouldBlockFn: () => !!document.querySelector("article.editing") || study.saving,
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
        className="relative mx-auto flex h-dvh max-w-230 flex-col items-center"
        ref={() => {
          const onShake = () => {
            if (reviewing && study.last && performance.now() - study.last.at < 15000) study.undo();
          };
          window.addEventListener("review-undo", onShake);
          window.addEventListener("kotoba-card-created", study.refresh);
          return () => {
            window.removeEventListener("review-undo", onShake);
            window.removeEventListener("kotoba-card-created", study.refresh);
          };
        }}
      >
        <p
          role="status"
          id="notice"
          className="absolute top-16 z-10 rounded-full bg-neutral-900/90 px-4 py-2 text-center text-emerald-200 empty:hidden"
        >
          {study.error}
        </p>
        <Outlet />
      </main>
      {dialog && (
        <Dialog id={dialog} title={dialog === "statistics" ? "統計" : "単語帳"} close={close}>
          {dialog === "statistics" ? (
            <Stats />
          ) : (
            <Words
              openEntry={(term, hit) => page.showDictionary({ term, hit })}
              Select={Select}
              lookup={lookup}
              play={actions.pronounce}
              stop={silence}
              session={session}
              clean={cleanText}
            />
          )}
        </Dialog>
      )}
      {page.dictionary !== undefined && (
        <Dialog id="dictionary" title="辞書" close={() => page.showDictionary(undefined)}>
          <Suspense fallback={<p>読み込み中…</p>}>
            <Dictionary card={reviewing && !dialog ? study.card?.id : undefined} Select={Select} initial={page.dictionary.term} initialHit={page.dictionary.hit} session={session} clean={cleanText}
              source={dialog ? "vocabulary" : reviewing ? "review" : "home"} />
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
          dismiss={dismiss}
        />
      )}
    </StudyContext.Provider>
  );
}

function Tools() {
  const { actions, open } = usePage();
  return (
    <>
      {window.kotoba && (
        <Button id="watch" title="⌘2" onClick={() => window.kotoba?.navigate("youtube")}>
          <YoutubeLogoIcon size={20} weight="fill" />YouTube
        </Button>
      )}
      <Button id="openDictionary" aria-label="辞書" className="gap-1.5 px-3 max-[420px]:size-11 max-[420px]:p-0"
        onClick={() => actions.dictionary("")}>
        <BookOpenIcon size={19} /><span className="max-[420px]:hidden">辞書</span>
      </Button>
      <Button className="px-3 max-[360px]:px-2" id="vocab" onClick={() => open("words")}>単語</Button>
      <Menu actions={actions} />
    </>
  );
}

function Mine() {
  const { study } = usePage();
  const { data } = useQuery(wordsQuery);
  const annotate = useMemo(() => data ? annotator(data.words) : undefined, [data]);
  return (
    <Suspense fallback={<p className="m-auto">読み込み中…</p>}>
      <Mining annotate={annotate} back={() => void router.navigate({ to: "/" })} save={async draft => {
        const result = await createCard(draft);
        if (result.added) study.refresh();
        return result;
      }} undo={async receipt => {
        const removed = await undoCreation(receipt);
        study.refresh();
        return removed;
      }} />
    </Suspense>
  );
}

function Home() {
  const {
    study: { card, refresh, busy, error },
    actions,
  } = usePage();
  const { due = 0, reviewed = 0, wake } = card ?? {};
  const date = new Date().toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short",
    timeZone: "Asia/Tokyo",
  });
  const progress = (100 * reviewed) / Math.max(1, reviewed + due);
  const next =
    wake && !due
      ? " · 次回 " +
        new Date(wake).toLocaleString("ja-JP", {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
  function start() {
    if (window.kotoba && card && !due && !busy) void router.navigate({ to: "/mine" });
    else if (card && !due && !busy) refresh();
    else void router.navigate({ to: "/review" });
  }
  return (
    <>
      <header className="pointer-events-none absolute top-[env(safe-area-inset-top)] z-10 flex w-full max-w-210 shrink-0 [&>*]:pointer-events-auto items-center gap-1.5 px-3 py-1.5 text-sm font-medium">
        <Button id="mine" className="mr-auto text-emerald-200"
          disabled={busy} onClick={() => void router.navigate({ to: "/mine" })}>
          ＋ 例文を追加
        </Button>
        <Tools />
      </header>
      <div
        id="home"
        className="my-auto flex max-h-full w-full max-w-sm flex-col overflow-y-auto px-6 py-20 text-center"
      >
        <p className="text-sm font-medium tracking-wide text-neutral-400">{date}</p>
        <h1 className="mt-3 text-xl font-semibold">今日の復習</h1>
        <div className="relative mx-auto my-[min(5dvh,36px)] grid size-[min(51vw,30dvh,210px)] place-items-center">
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 -rotate-90"
            fill="none"
            strokeWidth="3.5"
            aria-hidden="true"
          >
            <circle cx="50" cy="50" r="47" stroke="currentColor" className="text-neutral-800" />
            <circle
              cx="50"
              cy="50"
              r="47"
              pathLength="100"
              stroke="currentColor"
              strokeLinecap="round"
              strokeDasharray="100"
              strokeDashoffset={100 - progress}
              className="text-emerald-200 motion-safe:transition-[stroke-dashoffset]"
            />
          </svg>
          <div className="grid gap-1">
            <span className="text-sm text-neutral-400">残り</span>
            <strong id="remaining" className="text-5xl font-medium tracking-tight tabular-nums">
              {card ? due.toLocaleString("ja-JP") : "—"}
            </strong>
          </div>
        </div>
        <div className="mb-7 text-sm text-neutral-400" aria-live="polite">
          {card ? "復習済み " + reviewed + "回" + next : error ? "" : "読み込み中…"}
        </div>
        <Button id="start" variant="default" size="lg" onClick={start} disabled={busy}>
          {card && !due ? (window.kotoba ? "例文を追加" : "復習リストを更新") : reviewed ? "復習を続ける" : "復習を始める"}
          <ArrowRightIcon size={21} weight="bold" />
        </Button>
        <Button id="history" variant="ghost" className="mt-2 min-h-12 text-sm" onClick={actions.stats}>
          統計を見る
        </Button>
      </div>
    </>
  );
}

function Study() {
  const { study, lookup, observe } = usePage();
  const { card, last, undo } = study;
  const back = () => {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/", replace: true });
  };
  return (
    <Review
      key={study.loading ? "pending" : card?.id + "-" + card?.revision}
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
  );
}

function Stats() {
  const {
    study: { card, busy },
  } = usePage();
  const { data: days, error } = useQuery({ ...statsQuery, enabled: !busy });
  if (!days) return <p>{error ? "統計を読み込めませんでした。" : "読み込み中…"}</p>;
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
        className="mt-5 [&>div]:mt-3 [&>div]:grid [&>div]:grid-cols-[52px_1fr_44px] [&>div]:items-center [&>div]:gap-2 [&>div]:text-right [&>div]:tabular-nums"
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

function Login({ desktop }: { desktop: Desktop }) {
  const [message, status] = useState("");
  const latest = useRef(0);
  async function login(dialog: HTMLDialogElement) {
    const attempt = ++latest.current;
    status("ブラウザでパスキーを確認してください。");
    const signedIn = await desktop.login();
    if (attempt !== latest.current) return;
    if (signedIn) {
      dialog.close();
      status("");
    } else {
      status("ログインできませんでした。もう一度お試しください。");
    }
  }
  return (
    <dialog
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-neutral-950 text-center text-white open:grid open:place-content-center"
      onCancel={e => e.preventDefault()}
      ref={dialog => {
        if (!dialog) return;
        const show = () => {
          if (!dialog.open) dialog.showModal();
          for (const player of document.querySelectorAll("video,audio")) {
            if (player instanceof HTMLMediaElement) player.pause();
          }
        };
        return desktop.onLogin(show);
      }}
    >
      <div className="fixed inset-x-0 top-0 h-14 [-webkit-app-region:drag]" />
      <p role="status" className="mb-6 text-neutral-300">{message || "fluffest.com のパスキーでログインしてください。"}</p>
      <Button variant="default" size="lg" className="mx-auto" onClick={e => {
        const dialog = e.currentTarget.closest("dialog");
        if (dialog) void login(dialog);
      }}>{message ? "もう一度ブラウザを開く" : "ブラウザでログイン"}</Button>
    </dialog>
  );
}

const app = document.getElementById("app");
if (!app) throw new Error("画面を開けませんでした。");
window.addEventListener("pagehide", silence);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
void client.prefetchQuery(wordsQuery).then(() => client.prefetchQuery(progressQuery));
void client.prefetchQuery(statsQuery);
createRoot(app).render(
  <QueryClientProvider client={client}>
    {window.kotoba && <Login desktop={window.kotoba} />}
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
