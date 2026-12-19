import { load, save } from "./data.ts";
import { parse, mapWords } from "./parse.ts";

type Word = {word:string;reading:string;status:string;detail?:string};
let cached: Promise<Word[]> | undefined;

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0)-96));
}

async function vocabulary(): Promise<Word[]> {
  const response = await fetch("/api/words", { method:"POST" });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error("Could not load vocabulary. Reopen Words to retry.");
  return response.json();
}

export async function open(get: <T extends HTMLElement>(selector: string, type: new () => T) => T, lookup:(detail:readonly string[]) => void) {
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
  let words: Word[] = [];
  const matches = get("#matches", HTMLElement);
  get("#words p", HTMLElement).hidden = hosted;
  get("#words label", HTMLElement).hidden = hosted;
  get("#exitWords", HTMLButtonElement).onclick = () => dialog.close();
  matches.textContent = "Loading words…";
  search.oninput = null;
  results.replaceChildren();
  dialog.showModal();
  search.focus();
  search.select();
  try {
    words = hosted ? await (cached ??= vocabulary()) : await load() ?? [];
  } catch (error) {
    cached = undefined;
    matches.textContent = String(error);
    return;
  }

  let index = words.map(entry);
  function entry(word: Word) {
    return { word, fields: [normalize(word.word),normalize(word.reading)], status:normalize(word.status) };
  }
  function render() {
    const query = normalize(search.value.trim());
    const groups: [Word[],Word[],Word[]] = [[],[],[]];
    if (query) for (const {word,fields,status} of index) {
      if (fields.includes(query)) groups[0].push(word);
      else if (fields.some(field => field.startsWith(query))) groups[1].push(word);
      else if (fields.some(field => field.includes(query)) || status.includes(query)) groups[2].push(word);
    }
    const hits = query ? groups.flat() : words;
    get("#matches", HTMLElement).textContent = hits.length.toLocaleString() + " of " +
      words.length.toLocaleString() + " entries" + (hits.length > 50 ? " · first 50 shown" : "");
    results.replaceChildren(...hits.slice(0, 50).map((w) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.className = "flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5";
      const reading = document.createElement("span");
      reading.className = "text-sm text-neutral-400";
      reading.textContent = w.reading === w.word ? "" : w.reading;
      const state = document.createElement("small");
      state.className = "ml-auto text-xs text-neutral-400";
      state.textContent = w.status;
      button.append(w.word,reading,state);
      button.onclick = () => lookup(w.detail ? JSON.parse(w.detail) : [w.word,w.reading]);
      li.append(button);
      return li;
    }));
  }

  file.value = "";
  feedback.textContent = "";
  form.hidden = true;
  search.oninput = render;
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
          index = words.map(entry);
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
}
