import { mountControls } from "./features/controls/index.ts";
import { open as openWords } from "./features/vocabulary/index.ts";
import { overview, today } from "./features/study/index.ts";
import { enableShake, mountReview } from "./features/flashcards/index.ts";

function get<T extends Element>(selector: string, type: new () => T): T {
  const node = document.querySelector(selector);
  if (!(node instanceof type)) throw new Error(selector);
  return node;
}

const review = mountReview(get, (detail,anchor) => lookup(detail,anchor));
const message = get("#notice", HTMLElement);

let busy = false;
const undo = get("#undo", HTMLButtonElement);
let revert: (() => Promise<void>) | undefined;
let ratedAt = -Infinity;
const home = get("#home",HTMLElement);
const back = get("#back",HTMLButtonElement);
const start = get("#start",HTMLButtonElement);
const action = get("#action",HTMLElement);
const count = get("#count",HTMLElement);
const done = get("#done",HTMLElement);
const metrics = get("#metrics",HTMLElement);
let version = 0;

function updateCounts(due:number, reviewed:number) {
  metrics.textContent = "今日の復習 " + reviewed + "回 · 残り" + due + "枚";
  get("#remaining",HTMLElement).textContent = due.toLocaleString("ja-JP");
  get("#progress",SVGCircleElement).setAttribute("stroke-dashoffset",String(100 - 100 * reviewed / Math.max(1, reviewed + due)));
  done.textContent = "復習済み " + reviewed + "回";
}

async function showHome() {
  const current = ++version;
  review.leave();
  back.hidden = undo.hidden = true;
  count.textContent = "";
  home.hidden = false;
  message.textContent = "";
  get("#date",HTMLElement).textContent = new Date().toLocaleDateString("ja-JP",{month:"long",day:"numeric",weekday:"short",timeZone:"Asia/Tokyo"});
  action.textContent = "復習を始める";
  try {
    const data = await overview();
    if (current !== version) return;
    updateCounts(data.due,data.reviewed);
    if (!data.due && data.wake) done.textContent += " · 次回 " + new Date(data.wake).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
    action.textContent = !data.due ? "復習リストを更新" : data.reviewed ? "復習を続ける" : "復習を始める";
  } catch {
    if (current === version) done.textContent = "読み込めませんでした";
  }
}
back.onclick = showHome;
start.onclick = () => run(async () => {
  version++;
  action.textContent = "読み込み中…";
  try { await openToday(); }
  finally { action.textContent = "復習を始める"; }
});
get("#history",HTMLButtonElement).onclick = openStats;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !home.hidden && !busy) void showHome();
});

undo.onclick = () => run(async () => {
  if (!revert) return;
  await revert();
  revert = undefined;
  undo.disabled = true;
  await openToday();
});
const shake = enableShake(() => {
  if (home.hidden && !review.editing() && performance.now() - ratedAt < 15000) undo.click();
});

async function run(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  message.textContent = "";
  get("main", HTMLElement).inert = true;
  try {
    await action();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "エラーが発生しました。";
  } finally {
    get("main", HTMLElement).inert = false;
    busy = false;
  }
}

async function openToday() {
  const session = await today();
  updateCounts(session.due,session.reviewed);
  home.hidden = true;
  back.hidden = undo.hidden = false;
  review.study(session, (submit) => run(async () => {
    const rollback = review.advance();
    try {
      revert = await submit();
    } catch (error) {
      rollback?.();
      throw error;
    }
    ratedAt = performance.now();
    undo.disabled = false;
    await openToday();
  }));
}

const lookup = mountControls({
  stats: openStats,
  refresh: () => home.hidden ? run(openToday) : showHome(),
  logout: () => run(logout),
  shake,
  pronounce: review.pronounce,
  stop: review.stop,
});
get("#vocab", HTMLButtonElement).onclick = () => openWords(get, lookup);
const stats = get("#statistics", HTMLDialogElement);
get("#closeStats", HTMLButtonElement).onclick = () => stats.close();
async function openStats() {
  stats.showModal();
  const week = get("#week", HTMLElement);
  week.textContent = "読み込み中…";
  try {
    const response = await fetch("/api/stats", { method: "POST" });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error();
    const days: {day:string;total:number;again:number;elapsed:number;timed:number}[] = await response.json();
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
    week.textContent = "統計を読み込めませんでした。";
  }
}

window.addEventListener("keydown", event => {
  if (review.editing() || document.querySelector('dialog[open],[role="dialog"],[role="menu"]') || event.altKey || event.shiftKey || event.isComposing) return;
  if (!home.hidden) return;
  if (event.key === "Escape" && !event.defaultPrevented && !busy) {
    back.click();
    return;
  }
  const command = event.metaKey || event.ctrlKey;
  if (!command && /^[1-4]$/.test(event.key)) {
    if (!event.repeat && !busy) review.number(Number(event.key));
    return;
  }
  if (!command && event.key.toLowerCase() === "r") {
    const play = get("#play", HTMLButtonElement);
    if (!event.repeat && !busy && !play.hidden) play.click();
    return;
  }
  const reverse = command && event.key.toLowerCase() === "z";
  if (!reverse && (command || event.code !== "Space")) return;
  if (event.target instanceof HTMLButtonElement && event.target.matches(":focus-visible") && event.target.id !== "play" && !reverse) return;
  event.preventDefault();
  if (event.repeat || busy) return;
  if (reverse) undo.click();
  else review.space();
});

window.onpageshow = event => {
  if (event.persisted) location.reload();
};
void showHome();

async function logout() {
  const response = await fetch("/logout", { method: "POST" });
  if (!response.ok) throw new Error("ログアウトできませんでした。");
  location.replace("/");
}
