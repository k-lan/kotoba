import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { PlayIcon } from "@phosphor-icons/react/Play";
import { SparkleIcon } from "@phosphor-icons/react/Sparkle";
import { api, type GeneratedAction, type GeneratedCard, type GeneratedState } from "../../contracts.ts";
import { Button, Crossfade, smoothly, Switch } from "../../ui.tsx";
import { post } from "./queries.ts";

async function send<T>(action: GeneratedAction): Promise<T> {
  return (await post(api.generated, JSON.stringify(action))).json();
}

function Row({ card, play }: { card: GeneratedCard; play: (name: string, report: (text: string) => void) => void }) {
  const [status, report] = useState("");
  const [receipt, setReceipt] = useState<string>();
  const change = useMutation({
    mutationFn: async () => {
      if (receipt) {
        await post(api.generated, JSON.stringify({ action: "restore", eventId: receipt } satisfies GeneratedAction));
        return undefined;
      }
      return (await send<{ eventId: string }>({ action: "reject", id: card.id })).eventId;
    },
    onSuccess: setReceipt,
    onError: (error) => report(error.message),
  });
  return (
    <li className="ui-enter flex items-start gap-2 rounded-panel bg-surface p-3">
      <Button size="icon" variant="ghost" aria-label={card.target + "の例文を再生"} disabled={!card.audio || !!receipt}
        onClick={() => play(card.audio, report)}>
        <PlayIcon size={18} weight="fill" />
      </Button>
      <div className={"min-w-0 flex-1 pt-1.5 transition-opacity " + (receipt ? "opacity-40" : "")}>
        <p className="font-card text-lg leading-snug wrap-anywhere">{card.ja}</p>
        <p className="mt-1 font-card text-oak">{card.target}</p>
        <p className="text-sm whitespace-pre-line text-subtle wrap-anywhere">{card.definition}</p>
        <p role="status" className="text-sm text-subtle empty:hidden">{status}</p>
      </div>
      <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => change.mutate()}>
        {receipt ? "元に戻す" : "却下"}
      </Button>
    </li>
  );
}

export default function GeneratedCards({ play, refresh, loading }: {
  play: (name: string, report: (text: string) => void) => void;
  refresh: () => void;
  loading: ReactNode;
}) {
  const [message, setMessage] = useState("");
  const state = useQuery({
    queryKey: ["generated"],
    queryFn: () => send<GeneratedState>({ action: "state" }),
    gcTime: 0,
  });
  const change = useMutation({
    mutationFn: (on: boolean) => send<GeneratedState>({ action: "switch", on }),
    onMutate: () => smoothly(() => setMessage("")),
    onError: (error) => smoothly(() => setMessage(error.message)),
    onSuccess: refresh,
    onSettled: () => state.refetch(),
  });
  const making = useMutation({
    mutationFn: () => send<{ made: number; failed: number }>({ action: "make" }),
    onMutate: () => smoothly(() => setMessage("")),
    onError: (error) => smoothly(() => setMessage(error.message)),
    onSuccess: ({ made }) => smoothly(() => setMessage(made ? made + "枚作成しました。" : "新しいカードはありません。")),
    onSettled: () => state.refetch(),
  });
  if (state.isError && !state.data) return <Button variant="ghost" onClick={() => void state.refetch()}>再読み込み</Button>;
  const { on = false, ready = [] } = state.data ?? {};
  const checked = change.isPending ? change.variables : on;
  return (
    <Crossfade pending={!state.data} loading={loading}>
    <div className="grid gap-5">
      <label className="flex min-h-11 items-center justify-between gap-4">
        復習に加える
        <Switch id="generatedSwitch" checked={checked} disabled={change.isPending} onCheckedChange={(next) => change.mutate(next)} />
      </label>
      <section aria-labelledby="generatedReady" className="grid gap-2">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h3 id="generatedReady" className="text-sm text-subtle">待機中のカード {ready.length}枚</h3>
          <Button size="sm" disabled={making.isPending} onClick={() => making.mutate()}>
            <SparkleIcon size={16} />
            {making.isPending ? "作成中…" : "5枚作成"}
          </Button>
        </div>
        <p role="status" className="text-sm text-subtle empty:hidden">{message}</p>
        <ul className="grid gap-2">
          {ready.map((card) => <Row key={card.id} card={card} play={play} />)}
        </ul>
      </section>
    </div>
    </Crossfade>
  );
}
