import { mountControls } from "./features/controls/index.ts";
import { open as openWords, preloadWords } from "./features/vocabulary/index.ts";
import { fetchQueue, overview, prepare, type Session } from "./features/study/index.ts";
import { enableShake, mountReview } from "./features/flashcards/index.ts";

function get<T extends Element>(selector: string, type: new () => T): T {
  const node = document.querySelector(selector);
  if (!(node instanceof type)) throw new Error(selector);
  return node;
}

const review = mountReview(get, (detail,anchor) => lookup(detail,anchor));
const message = get("#notice", HTMLElement);

const undo = get("#undo", HTMLButtonElement);
let ratedAt = -Infinity;
const home = get("#home",HTMLElement);
const back = get("#back",HTMLButtonElement);
const start = get("#start",HTMLButtonElement);
const action = get("#action",HTMLElement);
const count = get("#count",HTMLElement);
const done = get("#done",HTMLElement);
const metrics = get("#metrics",HTMLElement);

function updateCounts(due:number, reviewed:number) {
  metrics.textContent = "今日の復習 " + reviewed + "回 · 残り" + due + "枚";
  get("#remaining",HTMLElement).textContent = due.toLocaleString("ja-JP");
  get("#progress",SVGCircleElement).setAttribute("stroke-dashoffset",String(100 - 100 * reviewed / Math.max(1, reviewed + due)));
  done.textContent = "復習済み " + reviewed + "回";
}

type Queue = Awaited<ReturnType<typeof fetchQueue>>;
let current: Session | undefined;
let loading: Promise<void> | undefined;
let writes: Promise<Queue | undefined> | undefined;
let expires = 0;
let epoch = 0;
let revert: {before:Session; send:() => Promise<void>} | undefined;

function report(error:unknown) {
  message.textContent = error instanceof Error ? error.message : "通信できませんでした。";
}

function counts(data: {due:number;reviewed:number;wake:Date | number | null | undefined}) {
  updateCounts(data.due,data.reviewed);
  if (!data.due && data.wake) done.textContent += " · 次回 " + new Date(data.wake).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  action.textContent = !data.due ? "復習リストを更新" : data.reviewed ? "復習を続ける" : "復習を始める";
}

function display(value:Session | undefined) {
  current = value;
  undo.disabled = !revert;
  if (value) counts(value);
  if (!home.hidden) return;
  if (!value) {
    review.leave();
    count.textContent = "読み込み中…";
    return;
  }
  value.warm();
  review.study(value,grade);
}

async function accept(queue: Queue, token:number) {
  if (token !== epoch) return;
  counts(queue);
  const value = await prepare(queue);
  if (token !== epoch || review.editing()) return;
  expires = Math.min(Date.now()+60000,queue.wake ?? Infinity);
  display(value);
}

function refresh() {
  if (writes || loading || review.editing()) return;
  const token = ++epoch;
  cachedStats = undefined;
  if (!home.hidden) warmStats();
  message.textContent = "";
  if (!home.hidden && "connection" in navigator && navigator.connection && typeof navigator.connection === "object" && "saveData" in navigator.connection && navigator.connection.saveData) {
    current = undefined;
    void overview().then(data => { if (token === epoch) counts(data); },report);
    return;
  }
  loading = fetchQueue().then(queue => accept(queue,token)).catch(error => {
    if (token !== epoch) return;
    report(error);
    count.textContent = "";
    if (current) counts(current);
    if (!current) done.textContent = "読み込めませんでした";
  }).finally(() => { loading = undefined; });
}

function navigate() {
  const studying = location.pathname === "/review";
  home.hidden = studying;
  back.hidden = undo.hidden = !studying;
  message.textContent = "";
  if (!studying) {
    review.leave();
    count.textContent = "";
    get("#date",HTMLElement).textContent = new Date().toLocaleDateString("ja-JP",{month:"long",day:"numeric",weekday:"short",timeZone:"Asia/Tokyo"});
    if (current && Date.now() < expires) warmStats();
  }
  if (current && Date.now() >= expires && !writes) current = undefined;
  display(current);
  if (!current) refresh();
}

back.onclick = () => {
  if (history.state?.fromHome) history.back();
  else {
    history.replaceState(null,"","/");
    navigate();
  }
};
start.onclick = () => {
  if (current?.due === 0 && !writes) {
    action.textContent = "更新中…";
    refresh();
    return;
  }
  history.pushState({fromHome:true},"","/review");
  navigate();
};
window.addEventListener("online", () => {
  if (!current) refresh();
});
window.onpopstate = () => {
  if (review.editing()) {
    history.pushState({fromHome:true},"","/review");
    return;
  }
  navigate();
};
get("#history",HTMLButtonElement).onclick = openStats;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !home.hidden && Date.now() >= expires) refresh();
});

function enqueue(change:() => Promise<Queue | undefined>) {
  const token = ++epoch;
  cachedStats = undefined;
  const pending = (writes ?? Promise.resolve()).then(change);
  writes = pending;
  void pending.then(async queue => {
    if (writes !== pending) return;
    writes = undefined;
    if (!home.hidden) warmStats();
    await accept(queue ?? await fetchQueue(),token);
  }).catch(error => {
    if (token !== epoch) return;
    writes = undefined;
    revert = undefined;
    display(undefined);
    refresh();
    report(error);
  });
}

function grade(index:number,elapsed:number) {
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  const before = current;
  const choice = before?.choices[index];
  if (!before || !choice) return;
  const receipt: NonNullable<typeof revert> = {before,send:async () => { throw new Error("評価を保存できませんでした。"); }};
  revert = receipt;
  ratedAt = performance.now();
  message.textContent = "";
  const preview = before.preview();
  if (!preview) counts({due:before.due-1,reviewed:before.reviewed+1,wake:before.wake});
  display(preview);
  enqueue(async () => {
    const result = await choice.submit(elapsed);
    receipt.send = result.undo;
    return result.next;
  });
}

undo.onclick = () => {
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  const last = revert;
  if (!last) return;
  revert = undefined;
  display(last.before.restored());
  enqueue(async () => {
    await last.send();
    return undefined;
  });
};

const shake = enableShake(() => {
  if (home.hidden && !review.editing() && performance.now() - ratedAt < 15000) undo.click();
});

const lookup = mountControls({
  stats: openStats,
  refresh,
  logout: () => { void logout().catch(report); },
  shake,
  pronounce: review.pronounce,
  stop: review.stop,
});
get("#vocab", HTMLButtonElement).onclick = () => openWords(get, lookup);
const stats = get("#statistics", HTMLDialogElement);
get("#closeStats", HTMLButtonElement).onclick = () => stats.close();
let cachedStats: ReturnType<typeof loadStats> | undefined;
async function loadStats() {
  await writes;
  const response = await fetch("/api/stats", { method: "POST" });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error();
  const days: {day:string;total:number;again:number;elapsed:number;timed:number}[] = await response.json();
  return days;
}
function warmStats() {
  void (cachedStats ??= loadStats()).catch(() => { cachedStats = undefined; });
}
async function openStats() {
  stats.showModal();
  const week = get("#week", HTMLElement);
  week.textContent = "読み込み中…";
  try {
    const days = await (cachedStats ??= loadStats());
    const total = days.reduce((sum,d) => sum + d.total, 0);
    const again = days.reduce((sum,d) => sum + d.again, 0);
    const peak = Math.max(1,...days.map(d => d.total));
    week.textContent = "直近7日間 · " + total + "回" + (total ? " · 正答率 " + Math.round(100*(total-again)/total) + "%" : "");
    const today = days.at(-1);
    const elapsed = days.reduce((sum,d) => sum+d.elapsed,0);
    const timed = days.reduce((sum,d) => sum+d.timed,0);
    const average = (ms:number,count:number) => count ? (ms/count/1000).toFixed(1)+"秒/枚" : "—";
    const timing = document.createElement("section");
    timing.className = "mb-5 grid grid-cols-2 gap-3";
    for (const [label,value] of [
      ["今日",average(today?.elapsed ?? 0,today?.timed ?? 0)],
      ["直近7日間",average(elapsed,timed)],
    ]) {
      const metric = document.createElement("div");
      metric.className = "rounded-2xl bg-white/5 p-3 text-xs text-neutral-400";
      const number = document.createElement("strong");
      number.className = "mt-1 block text-lg font-medium text-emerald-200 tabular-nums";
      number.textContent = value ?? "";
      metric.append(label ?? "",number);
      timing.append(metric);
    }
    week.prepend(timing);
    for (const day of days) {
      const row = document.createElement("div");
      const bar = document.createElement("span");
      bar.className = "h-2 overflow-hidden rounded-full bg-white/10";
      const fill = document.createElement("span");
      fill.className = "block h-full rounded-full bg-emerald-200";
      fill.style.width = day.total / peak * 100 + "%";
      bar.append(fill);
      row.append(day.day,bar,String(day.total));
      week.append(row);
    }
  } catch {
    cachedStats = undefined;
    week.textContent = "統計を読み込めませんでした。";
  }
}

window.addEventListener("keydown", event => {
  if (review.editing() || document.querySelector('dialog[open],[role="dialog"],[role="menu"]') || event.altKey || event.shiftKey || event.isComposing) return;
  if (!home.hidden) return;
  if (event.key === "Escape" && !event.defaultPrevented) {
    back.click();
    return;
  }
  const command = event.metaKey || event.ctrlKey;
  if (!command && /^[1-4]$/.test(event.key)) {
    if (!event.repeat) review.number(Number(event.key));
    return;
  }
  if (!command && event.key.toLowerCase() === "r") {
    const play = get("#play", HTMLButtonElement);
    if (!event.repeat && !play.hidden) play.click();
    return;
  }
  const reverse = command && event.key.toLowerCase() === "z";
  if (!reverse && (command || event.code !== "Space")) return;
  if (event.target instanceof HTMLButtonElement && event.target.matches(":focus-visible") && event.target.id !== "play" && !reverse) return;
  event.preventDefault();
  if (event.repeat) return;
  if (reverse) undo.click();
  else review.space();
});

window.onpageshow = event => {
  if (event.persisted) location.reload();
};
navigate();
void preloadWords().catch(() => {});

async function logout() {
  await writes;
  const response = await fetch("/logout", { method: "POST" });
  if (!response.ok) throw new Error("ログアウトできませんでした。");
  location.replace("/");
}
