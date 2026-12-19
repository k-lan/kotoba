type Word = {word:string;reading:string;status:string;detail?:string};
let cached: ReturnType<typeof vocabulary> | undefined;

function label(status:string) {
  switch (status.toUpperCase()) {
    case "KNOWN": return "習得済み";
    case "IGNORED": return "対象外";
    case "UNKNOWN": return "未習得";
    default: return "";
  }
}

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0)-96));
}

async function vocabulary() {
  const response = await fetch("/api/words", { method:"POST" });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error("単語帳を開き直してください。");
  const words: Word[] = await response.json();
  const index = words.map(word => ({
    word, fields: [normalize(word.word),normalize(word.reading)], status:label(word.status),
  }));
  return {words,index};
}

export function preloadWords() {
  return cached ??= vocabulary().catch(error => {
    cached = undefined;
    throw error;
  });
}

export async function open(get: <T extends HTMLElement>(selector: string, type: new () => T) => T, lookup:(detail:readonly string[], anchor:HTMLElement) => void) {
  const dialog = get("#words", HTMLDialogElement);
  const search = get("#search", HTMLInputElement);
  const results = get("#results", HTMLElement);
  let data: Awaited<ReturnType<typeof vocabulary>>;
  const matches = get("#matches", HTMLElement);
  get("#exitWords", HTMLButtonElement).onclick = () => dialog.close();
  matches.textContent = "読み込み中…";
  search.oninput = null;
  results.replaceChildren();
  dialog.showModal();
  search.focus();
  search.select();
  try {
    data = await preloadWords();
  } catch {
    matches.textContent = "単語帳を読み込めませんでした。";
    return;
  }

  const {words,index} = data;
  function render() {
    const query = normalize(search.value.trim());
    const groups: [Word[],Word[],Word[]] = [[],[],[]];
    if (query) for (const {word,fields,status} of index) {
      if (fields.includes(query)) groups[0].push(word);
      else if (fields.some(field => field.startsWith(query))) groups[1].push(word);
      else if (fields.some(field => field.includes(query)) || status.includes(query)) groups[2].push(word);
    }
    const hits = query ? groups.flat() : words;
    matches.textContent = hits.length.toLocaleString() + "件" + (hits.length > 50 ? " · 先頭50件を表示" : "");
    results.replaceChildren(...hits.slice(0, 50).map((w) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.className = "flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5";
      const reading = document.createElement("span");
      reading.className = "text-sm text-neutral-400";
      reading.textContent = w.reading === w.word ? "" : w.reading;
      const state = document.createElement("small");
      state.className = "ml-auto text-xs text-neutral-400";
      state.textContent = label(w.status);
      button.append(w.word,reading,state);
      button.onclick = () => lookup(w.detail ? JSON.parse(w.detail) : [w.word,w.reading],button);
      li.append(button);
      return li;
    }));
  }

  let frame = 0;
  search.oninput = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };
  dialog.onclose = () => cancelAnimationFrame(frame);
  render();
}
