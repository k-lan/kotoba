import type { ComponentProps, ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react/X";
import { Dialog as Panel } from "radix-ui";
import { Button, useExit } from "../../ui.tsx";

const titles = { statistics: "統計", words: "単語帳", dictionary: "辞書", generated: "自動作成カード", deleted: "削除したカード" };

export function Modal({ close, className, children, ...props }: ComponentProps<typeof Panel.Content> & { close: () => void }) {
  const { root, content } = useExit(close);
  return (
    <Panel.Root {...root}>
      <Panel.Portal>
        <Panel.Overlay className="ui-enter fixed inset-0 z-30 bg-black/60 backdrop-blur-sm data-[state=closed]:ui-exit" />
        <Panel.Content
          ref={content}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={"fixed top-1/2 left-1/2 z-40 w-[min(94%,450px)] -translate-1/2 rounded-3xl bg-raised text-ink outline-none ui-enter data-[state=closed]:ui-exit " + className}
          {...props}
        >
          {children}
        </Panel.Content>
      </Panel.Portal>
    </Panel.Root>
  );
}

export function Dialog({ id, children, close }: { id: keyof typeof titles; children: ReactNode; close: () => void }) {
  return (
    <Modal
      close={close}
      id={id}
      aria-describedby={undefined}
      onEscapeKeyDown={(e) => {
        if (document.querySelector('[data-slot="word-popover"]')) e.preventDefault();
      }}
      className="[&#dictionary]:w-[min(96%,600px)] [&#dictionary]:max-h-[94dvh] [&#dictionary]:h-[min(calc(60svh+12rem),772px)] [&#statistics]:min-h-[min(32rem,85dvh)] [&#generated]:h-[min(36rem,85dvh)] [&#dictionary]:p-4 flex max-h-[85dvh] flex-col p-5"
    >
      <Panel.Close asChild>
        <Button aria-label="閉じる" variant="ghost" size="icon" className="absolute top-5 right-5 [#dictionary_&]:top-4 [#dictionary_&]:right-4">
          <XIcon size={20} />
        </Button>
      </Panel.Close>
      <Panel.Title className="mb-4 shrink-0 pr-12 text-xl leading-11 font-semibold">{titles[id]}</Panel.Title>
      {id === "dictionary" ? <div className="min-h-0 flex-1">{children}</div> : (
        <div className="scroll-fade -mx-4 -mb-4 min-h-0 rounded-b-[20px] flex-1 overflow-auto overscroll-contain px-4 pb-4">{children}</div>
      )}
    </Modal>
  );
}
