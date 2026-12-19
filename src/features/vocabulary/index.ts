import { load, save } from "./data.ts";
import { parse, mapWords } from "./parse.ts";

export async function open(get: <T extends HTMLElement>(selector: string, type: new () => T) => T) {
  const dialog = get("#words", HTMLDialogElement);
  const file = get("#json", HTMLInputElement);
  const form = get("#words form", HTMLFormElement);
  const term = get("#term", HTMLSelectElement);
  const reading = get("#reading", HTMLSelectElement);
  const status = get("#sourceStatus", HTMLSelectElement);
  const feedback = get("#feedback", HTMLElement);
  const search = get("#search", HTMLInputElement);
  const results = get("#results", HTMLElement);
  const sample = get("#sample", HTMLElement);
  const submit = get("#words form button", HTMLButtonElement);
  const hosted = document.documentElement.dataset["study"] === "cloud";
  let words: {word:string;reading:string;status:string}[] = [];
  if (hosted) {
    const response = await fetch("/api/words", { method:"POST" });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error("Could not load vocabulary");
    words = await response.json();
    get("#words p", HTMLElement).hidden = true;
    get("#words label", HTMLElement).hidden = true;
  } else words = await load() ?? [];

  function render() {
    const query = search.value.trim().toLowerCase();
    const hits = words.filter((w) =>
      [w.word, w.reading, w.status].some((s) => s.toLowerCase().includes(query)),
    );
    get("#matches", HTMLElement).textContent = hits.length.toLocaleString() + " of " +
      words.length.toLocaleString() + " entries" + (hits.length > 50 ? " · first 50 shown" : "");
    results.replaceChildren(...hits.slice(0, 50).map((w) => {
      const li = document.createElement("li");
      li.textContent = [w.word, w.reading, w.status].filter(Boolean).join(" · ");
      return li;
    }));
  }

  file.value = "";
  feedback.textContent = "";
  form.hidden = true;
  search.oninput = render;
  get("#exitWords", HTMLButtonElement).onclick = () => dialog.close();
  file.onchange = async () => {
    form.hidden = true;
    feedback.textContent = "";
    const selected = file.files?.[0];
    if (!selected) return;
    try {
      const { rows, keys } = parse(await selected.text());
      if (file.files?.[0] !== selected) return;
      function setup(select: HTMLSelectElement, names: RegExp) {
        select.replaceChildren(new Option("Choose…", ""), ...keys.map((k) => new Option(k, k)));
        select.value = keys.find((k) => names.test(k)) ?? "";
      }
      setup(term, /^(dictForm|word|term|surface|expression)$/i);
      setup(reading, /^(secondary|reading|kana|pronunciation)$/i);
      setup(status, /^(knownStatus|status|state|wordstatus)$/i);
      function preview() {
        try {
          const [first] = mapWords(rows.slice(0, 1), term.value, reading.value, status.value);
          sample.textContent = [rows.length + " entries", first?.word, first?.reading, first?.status]
            .filter(Boolean).join(" · ");
          submit.disabled = false;
        } catch (error) {
          sample.textContent = String(error);
          submit.disabled = true;
        }
      }
      submit.textContent = words.length ? "Replace local word list" : "Save words to device";
      form.onchange = preview;
      preview();
      form.hidden = false;
      form.onsubmit = async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const mapped = mapWords(rows, term.value, reading.value, status.value);
          await save(mapped);
          words = mapped;
          form.hidden = true;
          search.value = "";
          feedback.textContent = words.length.toLocaleString() + " entries saved locally.";
          render();
        } catch (error) {
          feedback.textContent = String(error);
        } finally {
          submit.disabled = false;
        }
      };
    } catch (error) {
      feedback.textContent = String(error);
    }
  };
  render();
  dialog.showModal();
}
