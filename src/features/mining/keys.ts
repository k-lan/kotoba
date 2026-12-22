const keys = new Map([
  ["a", "previous"], ["arrowleft", "previous"], ["d", "next"], ["arrowright", "next"],
  ["s", "replay"], ["arrowdown", "replay"], ["w", "hide"], ["arrowup", "hide"],
  ["g", "browser"], ["c", "copy"], ["q", "save"], ["e", "edit"], ["l", "group"],
]);

export const typing = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest("input,textarea,select,[contenteditable],[role=textbox]");

export function shortcut(
  event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing">,
  local = false,
) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  const key = event.key.toLowerCase();
  if (local && key === "f" && !event.shiftKey) return "fullscreen";
  const action = keys.get(key);
  if (event.shiftKey) {
    if (action === "browser") return "menu";
    return;
  }
  return action;
}
