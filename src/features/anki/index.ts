import type { mapNotes } from "./parser.ts";

export function mountImport(
  get: <T extends HTMLElement>(selector: string, type: new () => T) => T,
  load: (cards: ReturnType<typeof mapNotes>, total: number) => void,
  setMedia: (files: ReadonlyMap<string, File>) => void,
) {
  const form = get("form", HTMLFormElement);
  const notes = get("#notes", HTMLInputElement);
  const sentence = get("#sentence", HTMLSelectElement);
  const meaning = get("#meaning", HTMLSelectElement);
  const error = get("#error", HTMLElement);
  get("#media", HTMLInputElement).onchange = () => {
    const media = new Map<string, File>();
    for (const file of get("#media", HTMLInputElement).files ?? [])
      media.set(file.name, file);
    setMedia(media);
  };
  notes.onchange = async () => {
    form.hidden = true;
    error.textContent = "";
    const file = notes.files?.[0];
    if (!file) return;
    try {
      const { readNotes, mapNotes } = await import("./parser.ts");
      const { rows, names } = readNotes(await file.text());
      if (file !== notes.files?.[0]) return;
      for (const select of [sentence, meaning]) {
        select.replaceChildren(
          ...names.map(
            (name, i) =>
              new Option(name + " · " + rows[0]?.[i]?.slice(0, 45), String(i)),
          ),
        );
      }
      meaning.selectedIndex = 1;
      form.hidden = false;
      form.onsubmit = (e) => {
        e.preventDefault();
        try {
          load(mapNotes(rows, sentence.selectedIndex, meaning.selectedIndex), rows.length);
          error.textContent = "";
          get("details", HTMLDetailsElement).open = false;
        } catch (e) {
          error.textContent = String(e);
        }
      };
    } catch (e) {
      if (file !== notes.files?.[0]) return;
      error.textContent = String(e);
    }
  };
}
