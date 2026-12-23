import { dialogTitles } from "../ui.tsx";
import type { EditorFrame } from "../features/mining/index.ts";

function show(dialog: HTMLDialogElement) {
  dialog.showModal();
  dialog.querySelector("textarea")?.focus({ preventScroll: true });
  return () => dialog.close();
}

export const OverlayEditor: EditorFrame = ({ busy, close, children }) => (
  <dialog id="editor" aria-labelledby="editorTitle" ref={show} closedby="any" onCancel={e => {
    e.preventDefault();
    if (!busy) close();
  }}>
    <header>
      <h2 id="editorTitle">{dialogTitles.editor}</h2>
      <button type="button" aria-label="閉じる" disabled={busy} onClick={close}>×</button>
    </header>
    <div className="scroll-fade">{children}</div>
  </dialog>
);
