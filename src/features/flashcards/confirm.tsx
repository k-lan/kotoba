import { useRef, useState } from "react";
import { Dialog as Panel } from "radix-ui";
import { Button, Modal, Switch } from "../../ui.tsx";

export function ConfirmDelete({ word, remove, close }: { word: string; remove: (unknown: boolean) => void; close: () => void }) {
  const [unknown, setUnknown] = useState(false);
  const confirm = useRef<HTMLButtonElement>(null);
  return (
    <Modal id="confirmDelete" close={close} className="grid gap-5 p-5"
      onOpenAutoFocus={(event) => { event.preventDefault(); confirm.current?.focus(); }}>
      <div className="grid gap-1">
        <Panel.Title className="text-xl font-semibold">カードを削除しますか？</Panel.Title>
        <Panel.Description className="text-sm text-subtle">「削除したカード」からいつでも元に戻せます。</Panel.Description>
      </div>
      {word && (
        <label className="flex min-h-11 items-center justify-between gap-4">
          <span className="min-w-0 wrap-anywhere"><span className="font-card text-oak">{word}</span>を未習得にする</span>
          <Switch id="markUnknown" checked={unknown} onCheckedChange={setUnknown} />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Panel.Close asChild><Button variant="ghost">キャンセル</Button></Panel.Close>
        <Button ref={confirm} className="px-6 text-danger" onClick={() => remove(unknown)}>削除</Button>
      </div>
    </Modal>
  );
}
