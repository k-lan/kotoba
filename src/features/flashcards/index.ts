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
    const meter = get("progress", HTMLProgressElement);
    meter.max = cards.length;
    meter.value = position + 1;
    get("#source", HTMLElement).textContent = media.has(card.audio)
      ? "Play recording"
      : "Play with local voice";
    get("#ja", HTMLElement).textContent = shown ? card.ja : "What did you hear?";
    get("#en", HTMLElement).textContent = shown
      ? card.en
      : "Listen, then repeat the sentence aloud.";
    get("#flip", HTMLButtonElement).textContent = shown ? "Hide answer" : "Reveal answer";
    get("#back", HTMLButtonElement).disabled = position === 0;
    get("#next", HTMLButtonElement).disabled = position === cards.length - 1;
  }

  function move(index: number) {
    stop();
    status.textContent = "";
    position = index;
    shown = false;
    render();
  }

  get("#play", HTMLButtonElement).onclick = () => {
    stop();
    status.textContent = "";
    stop = play(current(), media, (message) => (status.textContent = message));
  };
  get("#flip", HTMLButtonElement).onclick = () => {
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
