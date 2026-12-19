import { mountControls } from "./features/controls/index.ts";
import { open as openWords } from "./features/vocabulary/index.ts";
import { mountImport } from "./features/anki/index.ts";
import { enableShake, mountReview } from "./features/flashcards/index.ts";

function get<T extends HTMLElement>(selector: string, type: new () => T): T {
  const node = document.querySelector(selector);
  if (!(node instanceof type)) throw new Error(selector);
  return node;
}

const review = mountReview(get, detail => lookup(detail));
const message = get("#notice", HTMLElement);

const add = get("#save", HTMLButtonElement);
let busy = false;
const undo = get("#undo", HTMLButtonElement);
let revert: (() => Promise<void>) | undefined;
let ratedAt = -Infinity;

undo.onclick = () => run(async () => {
  if (!revert) return;
  await revert();
  revert = undefined;
  undo.disabled = true;
  await openToday();
});
const shake = enableShake(() => {
  if (get("article", HTMLElement).classList.contains("studying") && performance.now() - ratedAt < 15000) undo.click();
});

async function run(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  message.textContent = "";
  get("main", HTMLElement).inert = true;
  try {
    await action();
  } catch (error) {
    message.textContent = String(error);
  } finally {
    get("main", HTMLElement).inert = false;
    busy = false;
  }
}

async function openToday() {
  const study = await import("./features/study/index.ts");
  const session = await study.today();
  get("#metrics", HTMLElement).textContent = session.reviewed + " ratings today · " + session.due + " due · " + session.total.toLocaleString() + " cards";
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


add.onclick = () => run(async () => {
  const study = await import("./features/study/index.ts");
  const { notes, files } = review.preview();
  const added = await study.save(notes, files);
  await openToday();
  message.textContent = added + " added · " + (notes.length - added) + " already saved";
});

mountImport(get, review.load, review.setMedia);
const lookup = mountControls({
  stats: openStats,
  refresh: () => run(openToday),
  logout: () => run(logout),
  importNotes: () => get("#anki", HTMLDialogElement).showModal(),
  shake,
  pronounce: review.pronounce,
  stop: review.stop,
});
get("#vocab", HTMLButtonElement).onclick = () => openWords(get, lookup);
const stats = get("#statistics", HTMLDialogElement);
get("#closeStats", HTMLButtonElement).onclick = () => stats.close();
async function openStats() {
  stats.showModal();
  if (document.documentElement.dataset["study"] !== "cloud") return;
  const week = get("#week", HTMLElement);
  week.textContent = "Loading activity…";
  try {
    const response = await fetch("/api/stats", { method: "POST" });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error();
    const days: {day:string;total:number;again:number;elapsed:number;timed:number}[] = await response.json();
    const total = days.reduce((sum,d) => sum + d.total, 0);
    const again = days.reduce((sum,d) => sum + d.again, 0);
    const peak = Math.max(1,...days.map(d => d.total));
    week.textContent = "Last 7 days · " + total + " ratings" + (total ? " · " + Math.round(100*(total-again)/total) + "% passed" : "");
    const today = days.at(-1);
    const elapsed = days.reduce((sum,d) => sum+d.elapsed,0);
    const timed = days.reduce((sum,d) => sum+d.timed,0);
    const average = (ms:number,count:number) => count ? (ms/count/1000).toFixed(1)+" s/card" : "—";
    const timing = document.createElement("section");
    timing.className = "mb-5 grid grid-cols-2 gap-3";
    for (const [label,value] of [
      ["Today",average(today?.elapsed ?? 0,today?.timed ?? 0)],
      ["Last 7 days",average(elapsed,timed)],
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
    week.textContent = "Could not load activity. Try again.";
  }
}

window.addEventListener("keydown", event => {
  if (document.querySelector('dialog[open],[role="dialog"],[role="menu"]') || event.altKey || event.shiftKey || event.isComposing) return;
  const command = event.metaKey || event.ctrlKey;
  if (!command && event.key.toLowerCase() === "r") {
    if (!event.repeat && !busy) get("#play", HTMLButtonElement).click();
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

if (document.documentElement.dataset["study"] === "local") {
  void run(async () => {
    const study = await import("./features/study/index.ts");
    await study.restore();
    await openToday();
  });
}

if (document.documentElement.dataset["study"] === "cloud") {
  window.onpageshow = event => {
    if (event.persisted) location.reload();
  };
  void run(openToday);
}

async function logout() {
  const response = await fetch("/logout", { method: "POST" });
  if (!response.ok) throw new Error("Sign out failed. Try again.");
  location.replace("/");
}
