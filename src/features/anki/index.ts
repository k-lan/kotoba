import type { mapNotes } from "./parser.ts";

export function mountImport(
  get: <T extends HTMLElement>(selector: string, type: new () => T) => T,
  load: (cards: ReturnType<typeof mapNotes>, total: number) => void,
  setMedia: (files: ReadonlyMap<string, File>) => void,
) {
  const dialog = get("#anki", HTMLDialogElement);
  const form = get("#anki form", HTMLFormElement);
  const notes = get("#notes", HTMLInputElement);
  const media = get("#media", HTMLInputElement);
  const error = get("#error", HTMLElement);
  const controls = {
    sentence: get("#sentence", HTMLSelectElement),
    target: get("#word", HTMLSelectElement),
    definition: get("#definitions", HTMLSelectElement),
    image: get("#image", HTMLSelectElement),
    audio: get("#audio", HTMLSelectElement),
  };
  get("#import", HTMLButtonElement).onclick = () => dialog.showModal();
  get("#close", HTMLButtonElement).onclick = () => dialog.close();
  media.onchange = () => {
    const files = new Map<string, File>();
    for (const file of media.files ?? []) files.set(file.name, file);
    setMedia(files);
  };
  notes.onchange = async () => {
    form.hidden = true;
    form.onsubmit = null;
    error.textContent = "";
    const file = notes.files?.[0];
    if (!file) return;
    try {
      const { readNotes, mapNotes, plain } = await import("./parser.ts");
      const { rows, names, fields } = readNotes(await file.text());
      if (file !== notes.files?.[0]) return;
      for (const [key, select] of Object.entries(controls)) {
        select.replaceChildren(
          new Option(key === "sentence" ? "Choose a field" : "None", "-1"),
          ...names.map((name, i) => {
            const sample = plain(rows[0]?.[i] ?? "").slice(0, 35);
            return new Option(sample ? name + " · " + sample : name, String(i));
          }),
        );
      }
      function bind(key: keyof typeof fields) {
        const select = controls[key];
        select.value = String(fields[key]);
        select.onchange = () => {
          fields[key] = Number(select.value);
        };
      }
      bind("sentence");
      bind("target");
      bind("definition");
      bind("image");
      bind("audio");
      form.hidden = false;
      form.onsubmit = (event) => {
        event.preventDefault();
        try {
          load(mapNotes(rows, fields), rows.length);
          error.textContent = "";
          dialog.close();
        } catch (e) {
          error.textContent = String(e);
        }
      };
    } catch (e) {
      if (file === notes.files?.[0]) error.textContent = String(e);
    }
  };
}
