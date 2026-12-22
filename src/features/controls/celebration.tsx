import { Dialog as Panel } from "radix-ui";
import { Button } from "../../ui.tsx";
import { Modal } from "./dialog.tsx";

const colors = ["bg-oak", "bg-leaf", "bg-ink/40"];

export function Celebration({ close }: { close: () => void }) {
  return (
    <Modal id="celebration" close={close} className="grid justify-items-center gap-4 overflow-hidden px-6 py-14 text-center">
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
      <Panel.Close asChild><Button variant="default" size="lg" className="mt-2">やった！</Button></Panel.Close>
    </Modal>
  );
}
