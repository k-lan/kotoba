import { useWindowKey } from "../../ui.tsx";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { undoWindowMs, type Creation } from "../../contracts.ts";
import { targetChoices, timing, validate, type Save, type Selection, type UndoCreation } from "./model.ts";
import { chooserKey, typing } from "./keys.ts";
import { Editor, type EditorFrame } from "./editor.tsx";
import { WordChooser } from "./chooser.tsx";

export function useCards(save: Save, undo: UndoCreation, frame: EditorFrame) {
  const [editing, edit] = useState<Selection | "manual">();
  const [capturing, wait] = useState(false);
  const [message, report] = useState<string | { saved: string; word: string }>("");
  const [choice, offer] = useState<{ words: string[]; answer: (word?: string) => void }>();
  const pending = useRef<AbortController | null>(null);
  const timer = useRef<number>(0);
  const [history, setHistory] = useState<(Creation & { until: number })[]>([]);
  const last = history.at(-1);
  useEffect(function manageCapture() {
    return () => {
      pending.current?.abort();
      clearTimeout(timer.current);
    };
  }, []);
  function notify(text: typeof message, duration = 2500) {
    report(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => report(value => value === text ? "" : value), duration);
  }
  function close(result?: Awaited<ReturnType<Save>>, word = "") {
    edit(undefined);
    if (!result) return;
    if (!result.added) {
      if (result.existingTarget) return notify("「" + result.existingTarget + "」のカードがあります。", 5000);
      return notify("このカードは保存済みです。");
    }
    const receipt = result.receipt;
    if (!receipt) return notify("カードを保存しました。");
    const now = Date.now();
    setHistory(entries => [...entries.filter(entry => entry.until > now), { ...result, until: now + undoWindowMs }]);
    notify({ saved: receipt, word }, 10000);
  }
  const removal = useMutation({
    mutationFn: ({ receipt, source }: Creation) => undo(receipt, source),
    onSuccess(removed, { receipt }) {
      setHistory(entries => entries.filter(entry => entry.receipt !== receipt));
      notify(removed ? "カードの保存を取り消しました。" : "このカードはもう取り消せません。");
    },
    onError(error) { report(error.message); },
  });
  const busy = capturing || removal.isPending || !!choice;
  function undoLast() {
    if (!last || busy || pending.current || editing) return;
    if (last.until <= Date.now()) {
      setHistory([]);
      return notify("取り消し期限を過ぎました。");
    }
    removal.mutate(last);
  }
  useWindowKey(event => {
    if (!choice || !event.isTrusted || typing(event.target)) return;
    const answer = chooserKey(event, choice.words);
    if (!answer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) choice.answer(answer.word);
  }, true);
  useWindowKey(event => {
    if (editing || busy || !last) return;
    if (!event.isTrusted || event.defaultPrevented || event.isComposing || event.repeat ||
      event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || typing(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    undoLast();
  }, true);
  const status = typeof message === "string" ? message : <>
    {message.word && "「" + message.word + "」の"}カードを保存しました。
    {last?.receipt === message.saved &&
      <button type="button" id="undoCreation" aria-keyshortcuts="Meta+Z Control+Z"
        onClick={event => { event.stopPropagation(); undoLast(); }}>取り消す</button>}
  </>;
  function ask(words: string[]) {
    return new Promise<string | undefined>(resolve => {
      offer({ words, answer(word) { offer(undefined); resolve(word); } });
    });
  }
  async function mine(selection: Selection, preview = false) {
    if (busy || pending.current || editing) return;
    const { cue, time, source } = selection;
    report("");
    if (preview || !cue.text.trim()) return edit(selection);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      const choices = targetChoices(selection);
      const target = choices.length > 1 ? await ask(choices) : choices[0] ?? "";
      if (target === undefined || signal.aborted) return;
      wait(true);
      const clip = timing(cue, source.duration, time);
      validate(clip, source.duration);
      const media = await source.capture(clip, signal);
      signal.throwIfAborted();
      const result = await save({ ja: cue.text.trim(), target, definition: "", checkTarget: true, ...media });
      if (!signal.aborted) close(result, target);
    } catch (error) {
      if (!signal.aborted) report(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = null;
      wait(false);
    }
  }
  const editor = editing && <Editor frame={frame} selection={editing === "manual" ? undefined : editing} save={save} close={close} />;
  const chooser = choice && <WordChooser words={choice.words} answer={choice.answer} />;
  const notice = removal.isPending ? "保存を取り消し中…" : capturing ? "カードを保存中…" : status;
  return { editing, edit, capturing, busy, notice, report, mine, editor, chooser };
}
