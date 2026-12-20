import { useCallback, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { undoWindowMs, type Creation } from "../../contracts.ts";
import { timing, validate, type Save, type Selection, type UndoCreation } from "./model.ts";
import { Editor } from "./editor.tsx";

export function useCards(save: Save, undo: UndoCreation) {
  const [editing, edit] = useState<Selection | "manual">();
  const [capturing, wait] = useState(false);
  const [message, report] = useState<string | { saved: string }>("");
  const pending = useRef<AbortController | null>(null);
  const timer = useRef<number>(0);
  const [history, setHistory] = useState<(Creation & { until: number })[]>([]);
  const last = history.at(-1);
  const mount = useCallback(() => () => {
    pending.current?.abort();
    clearTimeout(timer.current);
  }, []);
  function notify(text: typeof message, duration = 2500) {
    report(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => report(value => value === text ? "" : value), duration);
  }
  function close(result?: Awaited<ReturnType<Save>>) {
    edit(undefined);
    if (!result) return;
    if (!result.added) {
      if (result.existingTarget) return notify("「" + result.existingTarget + "」のカードがあります。別の例文は E で追加できます。", 5000);
      return notify("このカードは保存済みです。");
    }
    const receipt = result.receipt;
    if (!receipt) return notify("カードを保存しました。");
    const now = Date.now();
    setHistory(entries => [...entries.filter(entry => entry.until > now), { ...result, until: now + undoWindowMs }]);
    notify({ saved: receipt }, 10000);
  }
  const removal = useMutation({
    mutationFn: ({ receipt, source }: Creation) => undo(receipt, source),
    onSuccess(removed, { receipt }) {
      setHistory(entries => entries.filter(entry => entry.receipt !== receipt));
      notify(removed ? "カードの保存を取り消しました。" : "このカードはもう取り消せません。");
    },
    onError(error) { report(error.message); },
  });
  const busy = capturing || removal.isPending;
  function undoLast() {
    if (!last || busy || pending.current || editing) return;
    if (last.until <= Date.now()) {
      setHistory([]);
      return notify("取り消し期限を過ぎました。");
    }
    removal.mutate(last);
  }
  function shortcuts() {
    if (editing || busy || !last) return;
    function key(event: KeyboardEvent) {
      if (!event.isTrusted || event.defaultPrevented || event.isComposing || event.repeat ||
        event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable],[role=textbox]"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      undoLast();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }
  const status = typeof message === "string" ? message : <>
    カードを保存しました。
    {last?.receipt === message.saved &&
      <button type="button" id="undoCreation" aria-keyshortcuts="Meta+Z Control+Z" title="⌘Z / Ctrl+Z"
        onClick={event => { event.stopPropagation(); undoLast(); }}>取り消す</button>}
  </>;
  async function mine(selection: Selection, preview = false) {
    if (busy || pending.current || editing) return;
    const { cue, time, source, target } = selection;
    report("");
    if (preview || !cue.text.trim()) return edit(selection);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    wait(true);
    try {
      const clip = timing(cue, source.duration, time);
      validate(clip, source.duration);
      const media = await source.capture(clip, signal);
      signal.throwIfAborted();
      close(await save({ ja: cue.text.trim(), target, definition: "", checkTarget: true, ...media }));
    } catch (error) {
      if (!signal.aborted) report(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = null;
      wait(false);
    }
  }
  const editor = editing && <Editor selection={editing === "manual" ? undefined : editing} save={save} close={close} />;
  const notice = removal.isPending ? "保存を取り消し中…" : capturing ? "カードを保存中…" : status;
  return { editing, edit, capturing, busy, notice, report, mount, mine, editor, shortcuts };
}
