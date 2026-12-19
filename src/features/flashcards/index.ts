import { renderDefinition } from "./definition.ts";
import { play, samples, type Card } from "./audio.ts";

type Session = {
  note: Card | undefined;
  media: ReadonlyMap<string, File>;
  reviewed: number;
  available: number;
  due: number;
  total: number;
  wake: Date | undefined;
  choices: { name: string; wait: string; submit: () => Promise<void> }[];
};

export function mountReview(
  get: <T extends HTMLElement>(selector: string, type: new () => T) => T,
) {
  let cards: readonly Card[] = samples;
  let position = 0;
  let shown = false;
  let stop = () => {};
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

  function current() {
    const card = cards[position];
    if (!card) throw new Error("Invalid review position");
    return card;
  }
  window.speechSynthesis?.getVoices();

  function render() {
    const empty = !!session && !session.note;
    const card = current();
    get("#deck", HTMLElement).textContent = session ? "Today" : cards === samples ? "Samples" : "Preview";
    get("#count", HTMLElement).textContent = session
      ? session.due + " due · " + session.available + " new"
      : position + 1 + " / " + cards.length;
    summary.hidden = !empty;
    back.hidden = next.hidden = !!session;
    save.hidden = !!session || cards === samples;
    ratings.hidden = !session || !shown;
    flip.hidden = empty || (!!session && shown);
    const textFirst = !empty && !shown && !card.audio && !card.image && cards !== samples;
    const passage = get("#passage", HTMLElement);
    passage.hidden = !textFirst;
    passage.textContent = textFirst ? card.ja : "";
    article.classList.toggle("reading", textFirst);
    playButton.hidden = empty;
    get("footer", HTMLElement).hidden = empty;
    article.classList.toggle("revealed", shown);
    answer.hidden = !shown;
    get("#ja", HTMLElement).textContent = shown ? card.ja : "";
    get("#target", HTMLElement).textContent = shown ? card.target : "";
    get("section", HTMLElement).hidden = !card.target && !card.definition;
    renderDefinition(get("#definition", HTMLElement), shown ? card.definition : "");
    flip.textContent = shown ? "Hide answer" : "Show answer";
    flip.setAttribute("aria-expanded", String(shown));
    playButton.title = media.has(card.audio) ? "Play recording" : "Play with local voice";
    back.disabled = position === 0;
    next.disabled = position === cards.length - 1;
  }

  function move(index: number) {
    stop();
    status.textContent = "";
    position = index;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const file = media.get(current().image);
    scene.hidden = true;
    scene.removeAttribute("src");
    imageUrl = "";
    if (file && file.type.startsWith("image/")) {
      imageUrl = URL.createObjectURL(file);
      scene.src = imageUrl;
      scene.hidden = false;
    }
    shown = false;
    render();
  }

  scene.onerror = () => { scene.hidden = true; };
  playButton.onclick = () => {
    stop();
    status.textContent = "";
    stop = play(current(), media, (message) => (status.textContent = message));
  };
  flip.onclick = () => {
    shown = !shown;
    render();
  };
  get("#back", HTMLButtonElement).onclick = () => move(position - 1);
  get("#next", HTMLButtonElement).onclick = () => move(position + 1);

  render();
  return {
    preview() {
      return { notes: cards, files: media };
    },
    study(value: Session, rate: (submit: () => Promise<void>) => void) {
      session = value;
      cards = value.note ? [value.note] : samples;
      media = value.media;
      ratings.replaceChildren();
      for (const choice of value.choices) {
        const button = document.createElement("button");
        const wait = document.createElement("small");
        wait.textContent = choice.wait;
        button.append(choice.name, wait);
        button.onclick = () => rate(choice.submit);
        ratings.append(button);
      }
      get("#headline", HTMLElement).textContent = value.total ? "All caught up" : "Start your collection";
      get("#stats", HTMLElement).textContent = value.total
        ? value.reviewed + " ratings today · " + value.total + " cards saved"
        : "Import Anki text notes, preview them, then choose Save to device.";
      get("#wake", HTMLElement).textContent = value.wake
        ? "Next review · " + value.wake.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
        : "";
      move(0);
      if (value.note) status.textContent = value.reviewed + (value.reviewed === 1 ? " rating today" : " ratings today");
    },
    load(imported: readonly Card[], total: number) {
      if (!imported.length) throw new Error("Empty deck");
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
