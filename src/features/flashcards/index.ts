import { reviewTimer } from "./timer.ts";
export { enableShake } from "./gestures.ts";
import { tapZones } from "./gestures.ts";
import { renderDefinition } from "./definition.ts";
import { play, samples, type Card } from "./audio.ts";

type Submit = (elapsedMs:number) => Promise<() => Promise<void>>;

type Session = {
  note: Card | undefined;
  upcoming?: Card[];
  media: ReadonlyMap<string, File>;
  reviewed: number;
  available: number;
  due: number;
  total: number;
  wake: Date | undefined;
  choices: { name: string; wait: string; submit: Submit }[];
};

export function mountReview(
  get: <T extends HTMLElement>(selector: string, type: new () => T) => T,
  lookup: (detail:readonly string[]) => void,
) {
  let cards: readonly Card[] = samples;
  let position = 0;
  let shown = false;
  const timer = reviewTimer();
  const active = () => !document.hidden && !document.querySelector('dialog[open],[role="dialog"],[role="menu"],main[inert]');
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
  new MutationObserver(() => {
    const visible = active();
    if (running && visible !== ticking) {
      ticking = visible;
      timer.update(visible);
    }
  }).observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:["open","inert"]});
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
  const flip = get("#flip", HTMLButtonElement);
  const playButton = get("#play", HTMLButtonElement);
  let session: Session | undefined;
  let previewFiles: ReadonlyMap<string, File> = new Map();
  const ratings = get("#ratings", HTMLElement);
  const summary = get("#summary", HTMLElement);
  const save = get("#save", HTMLButtonElement);
  const back = get("#back", HTMLButtonElement);
  const next = get("#next", HTMLButtonElement);
  let imageUrl = "";
  let imageFile: File | undefined;

  function current() {
    const card = cards[position];
    if (!card) throw new Error("Invalid review position");
    return card;
  }
  window.speechSynthesis?.getVoices();

  function words(selector:string, tokens:(string | string[])[] | undefined, fallback:string) {
    const node = get(selector, HTMLElement);
    node.replaceChildren();
    if (!shown) return;
    if (!tokens?.length) {
      node.textContent = fallback;
      return;
    }
    for (const token of tokens) {
      if (typeof token === "string") {
        node.append(token);
        continue;
      }
      const button = document.createElement("button");
      button.className = "inline cursor-pointer rounded-md text-inherit hover:bg-white/10 focus-visible:bg-white/10 active:bg-emerald-300/20";
      button.textContent = token[0] ?? "";
      button.onclick = () => lookup(token);
      node.append(button);
    }
  }

  function render() {
    article.scrollTop = 0;
    const empty = !!session && !session.note;
    const card = current();
    get("#deck", HTMLElement).textContent = session ? "" : cards === samples ? "Samples · " : "Preview · ";
    get("#count", HTMLElement).textContent = session
      ? session.due + " due" + (session.available ? " · " + session.available + " new" : "")
      : position + 1 + " / " + cards.length;
    summary.hidden = !empty;
    article.classList.toggle("studying", !!session);
    get("footer", HTMLElement).classList.toggle("prompt", !!session && !shown);
    back.hidden = next.hidden = !!session;
    save.hidden = !!session || cards === samples;
    ratings.hidden = !session || !shown;
    flip.hidden = empty || (!!session && shown);
    const textFirst = !empty && !shown && !card.audio && !card.image && cards !== samples;
    const passage = get("#passage", HTMLElement);
    passage.hidden = !textFirst;
    const details: (string | string[])[][] = card.detail ? JSON.parse(card.detail) : [];
    passage.textContent = textFirst ? details[0]?.map(t => typeof t === "string" ? t : t[0]).join("") ?? card.ja : "";
    article.classList.toggle("reading", textFirst);
    article.classList.toggle("listening", !empty && !shown && !textFirst);
    playButton.hidden = empty;
    get("footer", HTMLElement).hidden = empty;
    article.classList.toggle("revealed", shown);
    answer.hidden = !shown;
    words("#ja", details[0], card.ja);
    words("#target", details[1], card.target);
    get("section", HTMLElement).hidden = !card.target && !card.definition;
    renderDefinition(get("#definition", HTMLElement), shown ? card.definition : "");
    flip.textContent = shown ? "Hide answer" : "Show answer";
    flip.setAttribute("aria-expanded", String(shown));
    playButton.title = media.has(card.audio) ? "Play recording" : "Play with local voice";
    back.disabled = position === 0;
    next.disabled = position === cards.length - 1;
  }

  function replay() {
    stop();
    status.textContent = "";
    stop = play(player, current(), media, message => (status.textContent = message));
  }

  function autoplay() {
    if (session?.note && current().audio && !document.hidden) replay();
  }

  function move(index: number, keepAudio = false) {
    if (!keepAudio) {
      stop();
      status.textContent = "";
    }
    position = index;
    const file = media.get(current().image);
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

  tapZones(article, zone => {
    if (session && !session.note) return;
    if (zone === "middle" && !shown) flip.click();
    else if (session && shown && zone !== "middle") {
      ratings.querySelectorAll("button")[zone === "left" ? 0 : 2]?.click();
    }
  });

  scene.onerror = () => { scene.hidden = true; };
  playButton.onclick = replay;
  window.addEventListener("pagehide", () => stop());
  flip.onclick = () => {
    shown = !shown;
    render();
    if (shown) autoplay();
  };
  get("#back", HTMLButtonElement).onclick = () => move(position - 1);
  get("#next", HTMLButtonElement).onclick = () => move(position + 1);

  render();
  return {
    stop() { stop(); },
    async pronounce(name:string, text:string, report:(message:string) => void) {
      stop();
      const controller = new AbortController();
      stop = () => controller.abort();
      const files = new Map<string,File>();
      report("");
      if (name) {
        report("Loading recording…");
        try {
          const response = await fetch("/api/media?name="+encodeURIComponent(name), {method:"POST",signal:controller.signal});
          if (response.status === 401) location.replace("/");
          if (response.ok) {
            const blob = await response.blob();
            files.set(name,new File([blob],name,{type:blob.type}));
          }
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      if (controller.signal.aborted) return;
      report(name && !files.size ? "Recording unavailable. Using device voice." : "");
      stop = play(player,{...current(),ja:text,audio:name},files,report);
    },
    advance() {
      stop();
      const nextCard = session?.upcoming?.[0];
      if (!nextCard || [nextCard.audio,nextCard.image].some(name => name && !media.has(name))) return;
      const previous = cards;
      cards = [nextCard];
      move(0);
      autoplay();
      pendingAudio = media.get(nextCard.audio);
      return () => {
        pendingAudio = undefined;
        cards = previous;
        move(0);
        shown = true;
        render();
      };
    },
    space() {
      if (!flip.hidden) flip.click();
      else if (!ratings.hidden) ratings.querySelectorAll("button")[2]?.click();
    },
    preview() {
      return { notes: cards, files: media };
    },
    study(value: Session, rate: (submit: () => ReturnType<Submit>) => void) {
      session = value;
      cards = value.note ? [value.note] : samples;
      media = value.media;
      ratings.replaceChildren();
      for (const choice of value.choices) {
        const button = document.createElement("button");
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
      get("#headline", HTMLElement).textContent = value.total ? "All caught up" : "Start your collection";
      get("#stats", HTMLElement).textContent = value.total
        ? value.reviewed + " ratings today · " + value.total + " cards saved"
        : "Import Anki text notes, preview them, then choose Save to device.";
      get("#wake", HTMLElement).textContent = value.wake
        ? "Next review · " + value.wake.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
        : "";
      const confirmed = !!pendingAudio && !!value.note && pendingAudio === media.get(value.note.audio);
      pendingAudio = undefined;
      move(0, confirmed);
      if (!confirmed) autoplay();
      if (value.note) startTimer();
    },
    load(imported: readonly Card[], total: number) {
      if (!imported.length) throw new Error("Empty deck");
      running = false;
      session = undefined;
      media = previewFiles;
      cards = imported;
      move(0);
      status.textContent = cards.length + " of " + total + " notes loaded";
    },
    setMedia(files: ReadonlyMap<string, File>) {
      previewFiles = files;
      if (session) return;
      media = files;
      move(position);
    },
  };
}
