import { Button, Panel } from "../../ui.tsx";

const colors = ["bg-oak", "bg-leaf", "bg-ink/40"];

export function Celebration({ close }: { close: () => void }) {
  return (
    <Panel.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Panel.Portal>
        <Panel.Overlay className="ui-enter fixed inset-0 z-30 bg-black/60 backdrop-blur-sm" />
        <Panel.Content
          id="celebration"
          className="ui-enter fixed top-1/2 left-1/2 z-40 grid w-[min(94%,450px)] -translate-1/2 justify-items-center gap-4 overflow-hidden rounded-3xl bg-raised px-6 py-14 text-center text-ink outline-none"
        >
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {Array.from({ length: 36 }, (_, i) => (
              <span
                key={i}
                className={"confetti absolute -top-4 h-3 w-1.5 rounded-[1px] " + colors[i % colors.length]}
                style={{ left: (i * 37) % 100 + "%", animationDelay: (i % 12) * 0.14 + "s", animationDuration: 2.4 + (i % 5) * 0.35 + "s" }}
              />
            ))}
          </div>
          <Panel.Title className="font-card text-5xl text-oak">1万語、達成！</Panel.Title>
          <Panel.Description className="leading-relaxed break-keep">
            よく使われる1万語を<wbr />最後まで進めました。
            <br />
            おめでとうございます！
          </Panel.Description>
          <Button variant="default" size="lg" className="mt-2" onClick={close}>やった！</Button>
        </Panel.Content>
      </Panel.Portal>
    </Panel.Root>
  );
}
