import { cleanText } from "./definition.ts";

type Fields = { ja:string; target:string; definition:string };

export function mountEditor(
  get: <T extends HTMLElement>(selector:string, type:new () => T) => T,
  render: () => void,
) {
  const sentence = get("#sentenceEdit",HTMLTextAreaElement);
  const target = get("#targetEdit",HTMLInputElement);
  const definition = get("#definitionEdit",HTMLTextAreaElement);
  const fields = get("#fields",HTMLElement);
  const status = get("#editStatus",HTMLElement);
  const done = get("#doneEdit",HTMLButtonElement);
  const cancel = get("#cancelEdit",HTMLButtonElement);
  let commit: (() => Promise<void>) | undefined;
  let saving = false;

  function toggle(open:boolean) {
    fields.hidden = sentence.hidden = !open;
    get("#ja",HTMLElement).hidden = open;
    get("#target",HTMLElement).hidden = open;
    get("#definition",HTMLElement).hidden = open;
    get("#ratings",HTMLElement).hidden = open;
    get("section",HTMLElement).hidden = false;
    get("header",HTMLElement).inert = open;
    get("article",HTMLElement).classList.toggle("editing",open);
    if (!open) {
      commit = undefined;
      render();
    }
  }

  async function save() {
    if (!commit || saving) return;
    if (!sentence.value.trim()) {
      status.textContent = "例文を入力してください。";
      return;
    }
    const retry = commit;
    saving = true;
    status.textContent = "保存中…";
    const buttons = get("#ratings",HTMLElement);
    const header = get("header",HTMLElement);
    try {
      const pending = commit();
      toggle(false);
      header.inert = buttons.inert = true;
      await pending;
    } catch (error) {
      commit = retry;
      toggle(true);
      status.textContent = error instanceof Error ? error.message : "保存できませんでした。もう一度お試しください。";
    } finally {
      saving = false;
      buttons.inert = false;
      header.inert = !!commit;
    }
  }

  done.onclick = save;
  cancel.onclick = () => toggle(false);
  document.addEventListener("click",event => {
    if (!commit || !(event.target instanceof Element) || event.target.closest("#sentenceEdit,#fields,#play")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void save();
  },true);
  document.addEventListener("keydown",event => {
    if (!commit || saving || event.isComposing) return;
    if (event.key === "Escape") toggle(false);
    else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
    else return;
    event.preventDefault();
  });

  return {
    editing: () => !!commit || saving,
    open(card:Fields, persist:(values:Fields) => Promise<void>) {
      const initial = {ja:cleanText(card.ja),target:cleanText(card.target),definition:cleanText(card.definition)};
      sentence.value = initial.ja;
      target.value = initial.target;
      definition.value = initial.definition;
      status.textContent = "";
      commit = async () => {
        const values = {ja:sentence.value.trim(),target:target.value.trim(),definition:definition.value.trim()};
        const changed = {
          ja: values.ja === initial.ja ? card.ja : values.ja,
          target: values.target === initial.target ? card.target : values.target,
          definition: values.definition === initial.definition ? card.definition : values.definition,
        };
        if (changed.ja !== card.ja || changed.target !== card.target || changed.definition !== card.definition)
          await persist(changed);
      };
      toggle(true);
      sentence.focus();
    },
  };
}
