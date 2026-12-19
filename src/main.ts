import { mountImport } from "./features/anki/index.ts";
import { mountReview } from "./features/flashcards/index.ts";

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
  review.study(session, (submit) => run(async () => {
    await submit();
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
get("#vocab", HTMLButtonElement).onclick = () => run(async () => {
  const vocabulary = await import("./features/vocabulary/index.ts");
  await vocabulary.open(get);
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
