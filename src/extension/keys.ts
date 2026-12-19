const keys = new Map([
  ["a", "previous"], ["arrowleft", "previous"], ["d", "next"], ["arrowright", "next"],
  ["s", "replay"], ["arrowdown", "replay"], ["w", "hide"], ["arrowup", "hide"],
  ["g", "browser"], ["c", "copy"], ["q", "save"], ["e", "edit"],
]);

export function shortcut(event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing">) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  const action = keys.get(event.key.toLowerCase());
  if (event.shiftKey) {
    if (action === "hide") return "secondary";
    if (action === "browser") return "menu";
    return;
  }
  return action;
}
