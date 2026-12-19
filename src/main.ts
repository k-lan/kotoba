import { open as openWords } from "./features/vocabulary/index.ts";
import { mountImport } from "./features/anki/index.ts";
import { enableShake, mountReview } from "./features/flashcards/index.ts";

function get<T extends HTMLElement>(selector: string, type: new () => T): T {
  const node = document.querySelector(selector);
  if (!(node instanceof type)) throw new Error(selector);
  return node;
}

const review = mountReview(get);
const message = get("#notice", HTMLElement);
const today = get("#today", HTMLButtonElement);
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
enableShake(get("#shake", HTMLButtonElement), () => {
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

today.onclick = () => run(openToday);
add.onclick = () => run(async () => {
  const study = await import("./features/study/index.ts");
  const { notes, files } = review.preview();
  const added = await study.save(notes, files);
  await openToday();
  message.textContent = added + " added · " + (notes.length - added) + " already saved";
});

mountImport(get, review.load, review.setMedia);
get("#vocab", HTMLButtonElement).onclick = () => openWords(get);
const menu = get("#options", HTMLDialogElement);
get("#menu", HTMLButtonElement).onclick = () => menu.showModal();
menu.addEventListener("click", event => {
  if (event.target instanceof HTMLButtonElement && event.target.id !== "shake") menu.close();
}, true);
const stats = get("#statistics", HTMLDialogElement);
get("#closeStats", HTMLButtonElement).onclick = () => stats.close();
get("#statsButton", HTMLButtonElement).onclick = async () => {
  stats.showModal();
  if (document.documentElement.dataset["study"] !== "cloud") return;
  const week = get("#week", HTMLElement);
  week.textContent = "Loading activity…";
  try {
    const response = await fetch("/api/stats", { method: "POST" });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error();
    const days: {day:string;total:number;again:number}[] = await response.json();
    const total = days.reduce((sum,d) => sum + d.total, 0);
    const again = days.reduce((sum,d) => sum + d.again, 0);
    const peak = Math.max(1,...days.map(d => d.total));
    week.textContent = "Last 7 days · " + total + " ratings" + (total ? " · " + Math.round(100*(total-again)/total) + "% passed" : "");
    for (const day of days) {
      const row = document.createElement("div");
      const bar = document.createElement("meter");
      bar.max = peak;
      bar.value = day.total;
      row.append(day.day,bar,String(day.total));
      week.append(row);
    }
  } catch {
    week.textContent = "Could not load activity. Try again.";
  }
};

window.addEventListener("keydown", event => {
  if (document.querySelector("dialog[open]") || event.altKey || event.shiftKey || event.isComposing) return;
  const command = event.metaKey || event.ctrlKey;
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
  get("#logout", HTMLButtonElement).onclick = () => run(async () => {
    const response = await fetch("/logout", { method: "POST" });
    if (!response.ok) throw new Error("Sign out failed. Try again.");
    location.replace("/");
  });
  window.onpageshow = event => {
    if (event.persisted) location.reload();
  };
  void run(openToday);
}
