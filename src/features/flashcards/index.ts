import { reviewTimer } from "./timer.ts";
export { enableShake } from "./gestures.ts";
import { tapZones } from "./gestures.ts";
import { mountEditor } from "./editor.ts";
import { alignWords, cleanText, renderDefinition } from "./definition.ts";
import { play } from "./audio.ts";

type Card = {
  ja:string;
  target:string;
  definition:string;
  audio:string;
  image:string;
  detail?:string | null;
};

type Submit = (elapsedMs:number) => Promise<() => Promise<void>>;

type Session = {
  note: Card | undefined;
  edit: (fields: Pick<Card,"ja"|"target"|"definition">) => Promise<void>;
  upcoming?: Card[];
  media: ReadonlyMap<string, File>;
  reviewed: number;
  due: number;
  wake: Date | undefined;
  choices: { name: string; wait: string; submit: Submit }[];
};

export function mountReview(
  get: <T extends HTMLElement>(selector: string, type: new () => T) => T,
  lookup: (detail:readonly string[], anchor:HTMLElement) => void,
) {
  let card: Card | undefined;
  let shown = false;
  const timer = reviewTimer();
  const active = () => !document.hidden && !document.querySelector('dialog[open],[role="dialog"],[role="menu"],main[inert],article.editing');
  let running = false;
  let ticking = false;
  function update() {
    if (running) {
      ticking = active();
      timer.update(ticking);
    }
  }
  document.addEventListener("visibilitychange", update);
  document.addEventListener("pointerdown", update, true);
  document.addEventListener("keydown", update, true);
  const activity = new MutationObserver(() => {
    if (!running) return;
    const visible = active();
    if (visible !== ticking) {
      ticking = visible;
      timer.update(visible);
    }
  });
  activity.observe(document.body,{childList:true});
  for (const node of document.querySelectorAll("dialog,main,article"))
    activity.observe(node,{attributes:true,attributeFilter:["open","inert","class"]});
  function startTimer() {
    running = true;
    ticking = active();
    timer.reset(ticking);
  }
  const player = new Audio();
  let stop = () => {};
  let pendingAudio: File | undefined;
  let media: ReadonlyMap<string, File> = new Map();
  const status = get("#status", HTMLElement);
  const scene = get("#scene", HTMLImageElement);
  const article = get("article", HTMLElement);
  const answer = get("#answer", HTMLElement);
  const playButton = get("#play", HTMLButtonElement);
  let session: Session | undefined;
  const ratings = get("#ratings", HTMLElement);
  const summary = get("#summary", HTMLElement);
  let imageUrl = "";
  let imageFile: File | undefined;

  const edit = get("#edit",HTMLButtonElement);
  const editor = mountEditor(get, render);
  edit.onclick = () => {
    if (!shown || !session?.note) return;
    stop();
    editor.open(session.note,session.edit);
  };

  function words(selector:string, tokens:(string | string[])[] | undefined, fallback:string) {
    const node = get(selector, HTMLElement);
    node.replaceChildren();
    if (!shown) return;
    for (const token of alignWords(cleanText(fallback),tokens)) {
      if (typeof token === "string") {
        node.append(token);
        continue;
      }
      const button = document.createElement("button");
      button.className = "inline cursor-pointer rounded-md text-inherit hover:bg-white/10 focus-visible:bg-white/10 active:bg-emerald-300/20";
      button.textContent = token[0] ?? "";
      button.onclick = () => lookup(token,button);
      node.append(button);
    }
  }

  function render() {
    article.scrollTop = 0;
    if (!session) return;
    article.hidden = false;
    get("#count", HTMLElement).textContent = "残り" + session.due + "枚";
    summary.hidden = !!card;
    get("footer", HTMLElement).hidden = !shown;
    ratings.hidden = !shown;
    edit.hidden = !shown;
    answer.hidden = !shown;
    get("#ja",HTMLElement).hidden = !shown;
    article.classList.toggle("revealed", shown);
    playButton.hidden = !card || !media.has(card.audio);
    const passage = get("#passage", HTMLElement);
    const textFirst = !!card && !shown && !media.has(card.audio) && !media.has(card.image);
    passage.hidden = !textFirst;
    article.classList.toggle("listening", !!card && !shown && !textFirst);
    if (!card) return;
    passage.textContent = textFirst ? cleanText(card.ja) : "";
    if (!shown) return;
    const details: (string | string[])[][] = card.detail ? JSON.parse(card.detail) : [];
    words("#ja", details[0], card.ja);
    words("#target", details[1], card.target);
    get("section", HTMLElement).hidden = !card.target && !card.definition;
    renderDefinition(get("#definition", HTMLElement), shown ? card.definition : "");
  }

  function replay() {
    stop();
    status.textContent = "";
    if (!card) return;
    stop = play(player, media.get(card.audio), message => (status.textContent = message));
  }

  function autoplay() {
    if (card && media.has(card.audio) && !document.hidden) replay();
  }

  function move(next:Card | undefined, keepAudio = false) {
    if (!keepAudio) {
      stop();
      status.textContent = "";
    }
    card = next;
    const file = card ? media.get(card.image) : undefined;
    if (file !== imageFile) {
      imageFile = file;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      scene.hidden = true;
      scene.removeAttribute("src");
      imageUrl = "";
      if (file && file.type.startsWith("image/")) {
        imageUrl = URL.createObjectURL(file);
        scene.src = imageUrl;
        scene.hidden = false;
      }
    }
    shown = false;
    render();
  }

  function reveal() {
    if (!card || shown) return;
    shown = true;
    render();
    autoplay();
  }

  tapZones(article, zone => {
    if (editor.editing() || !card) return;
    if (zone === "middle") reveal();
    else if (shown) {
      ratings.querySelectorAll("button")[zone === "left" ? 0 : 2]?.click();
    }
  });

  scene.onerror = () => { scene.hidden = true; };
  playButton.onclick = replay;
  window.addEventListener("pagehide", () => stop());
  return {
    stop() { stop(); },
    leave() {
      running = false;
      timer.update(false);
      pendingAudio = undefined;
      session = undefined;
      move(undefined);
      article.hidden = true;
      get("footer",HTMLElement).hidden = edit.hidden = true;
      ratings.replaceChildren();
    },
    editing: editor.editing,
    async pronounce(name:string, report:(message:string) => void) {
      stop();
      const controller = new AbortController();
      stop = () => controller.abort();
      let file:File | undefined;
      report("");
      if (name) {
        report("音声を読み込み中…");
        try {
          const response = await fetch("/api/media?name="+encodeURIComponent(name), {method:"POST",signal:controller.signal});
          if (response.status === 401) location.replace("/");
          if (response.ok) {
            const blob = await response.blob();
            file = new File([blob],name,{type:blob.type});
          }
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      if (controller.signal.aborted) return;
      report("");
      stop = play(player,file,report);
    },
    advance() {
      stop();
      const nextCard = session?.upcoming?.[0];
      if (!nextCard || [nextCard.audio,nextCard.image].some(name => name && !media.has(name))) return;
      const previous = card;
      move(nextCard);
      autoplay();
      pendingAudio = media.get(nextCard.audio);
      return () => {
        pendingAudio = undefined;
        move(previous);
        shown = true;
        render();
      };
    },
    number(rating:number) {
      if (shown && session && !ratings.hidden) ratings.querySelectorAll("button")[rating-1]?.click();
    },
    space() {
      if (!shown) reveal();
      else if (!ratings.hidden) ratings.querySelectorAll("button")[2]?.click();
    },
    study(value: Session, rate: (submit: () => ReturnType<Submit>) => void) {
      session = value;
      media = value.media;
      ratings.replaceChildren();
      for (const [index,choice] of value.choices.entries()) {
        const button = document.createElement("button");
        button.setAttribute("aria-keyshortcuts",String(index+1));
        const wait = document.createElement("small");
        wait.textContent = choice.wait;
        button.append(choice.name, wait);
        button.onclick = () => {
          const elapsed = timer.finish();
          running = false;
          rate(async () => {
            try {
              return await choice.submit(elapsed);
            } catch (error) {
              startTimer();
              throw error;
            }
          });
        };
        ratings.append(button);
      }
      get("#headline", HTMLElement).textContent = "復習完了";
      get("#stats", HTMLElement).textContent = "今日の復習 " + value.reviewed + "回";
      get("#wake", HTMLElement).textContent = value.wake
        ? "次の復習 · " + value.wake.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" })
        : "";
      const confirmed = !!pendingAudio && !!value.note && pendingAudio === media.get(value.note.audio);
      pendingAudio = undefined;
      move(value.note, confirmed);
      if (!confirmed) autoplay();
      if (value.note) startTimer();
    },
  };
}
