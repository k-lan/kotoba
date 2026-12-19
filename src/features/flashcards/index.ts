import { renderDefinition } from "./definition.ts";
import { play, samples, type Card } from "./audio.ts";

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
  let imageUrl = "";

  function current() {
    const card = cards[position];
    if (!card) throw new Error("Invalid review position");
    return card;
  }
  window.speechSynthesis?.getVoices();

  function render() {
    const card = current();
    get("#deck", HTMLElement).textContent = cards === samples ? "Sample deck" : "Anki preview";
    get("#count", HTMLElement).textContent = position + 1 + " / " + cards.length;
    article.classList.toggle("revealed", shown);
    answer.hidden = !shown;
    get("#ja", HTMLElement).textContent = shown ? card.ja : "";
    get("#target", HTMLElement).textContent = shown ? card.target : "";
    get("section", HTMLElement).hidden = !card.target && !card.definition;
    renderDefinition(get("#definition", HTMLElement), shown ? card.definition : "");
    flip.textContent = shown ? "Hide answer" : "Show answer";
    flip.setAttribute("aria-expanded", String(shown));
    playButton.title = media.has(card.audio) ? "Play recording" : "Play with local voice";
    get("#back", HTMLButtonElement).disabled = position === 0;
    get("#next", HTMLButtonElement).disabled = position === cards.length - 1;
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
    load(imported: readonly Card[], total: number) {
      if (!imported.length) throw new Error("Empty deck");
      cards = imported;
      move(0);
      status.textContent = cards.length + " of " + total + " notes loaded";
    },
    setMedia(files: ReadonlyMap<string, File>) {
      media = files;
      move(position);
    },
  };
}
