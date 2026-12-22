import type { ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react/X";
import { Button, Panel, useExit } from "../../ui.tsx";

export function Dialog({
  id,
  title,
  children,
  close,
}: {
  id: "statistics" | "words" | "dictionary" | "generated";
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const { open, exit, content } = useExit(close);
  return (
    <Panel.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) exit();
      }}
    >
      <Panel.Portal>
        <Panel.Overlay className="ui-enter fixed inset-0 z-30 bg-black/60 backdrop-blur-sm data-[state=closed]:ui-exit" />
        <Panel.Content
          ref={content}
          id={id}
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (document.querySelector('[data-slot="word-popover"]')) e.preventDefault();
          }}
          className="fixed top-1/2 left-1/2 z-40 [&#dictionary]:w-[min(96%,600px)] [&#dictionary]:max-h-[94dvh] [&#dictionary]:h-[min(calc(60svh+12rem),772px)] [&#statistics]:min-h-[min(32rem,85dvh)] [&#generated]:h-[min(36rem,85dvh)] [&#dictionary]:p-4 max-h-[85dvh] w-[min(94%,450px)] -translate-1/2 overflow-auto overscroll-contain rounded-3xl bg-raised p-5 text-ink outline-none ui-enter data-[state=closed]:ui-exit"
        >
          <Panel.Close asChild>
            <Button
              id={id === "words" ? "exitWords" : id === "dictionary" ? "closeDictionary" : id === "generated" ? "closeGenerated" : "closeStats"}
              aria-label="閉じる"
              variant="ghost"
              size="icon"
              className="float-right"
            >
              <XIcon size={20} />
            </Button>
          </Panel.Close>
          <Panel.Title className="mb-4 text-xl leading-11 font-semibold">{title}</Panel.Title>
          {id === "dictionary" ? <div className="h-[calc(100%-3.75rem)]">{children}</div> : children}
        </Panel.Content>
      </Panel.Portal>
    </Panel.Root>
  );
}
