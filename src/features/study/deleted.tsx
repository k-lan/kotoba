import type { ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { DeletedCard } from "../../contracts.ts";
import { Button, Crossfade, smoothly } from "../../ui.tsx";
import { Japanese } from "../../words.tsx";
import { changeDeleted } from "./queries.ts";

export default function DeletedCards({ clean, refresh, loading }: {
  clean: (text: string) => string;
  refresh: () => void;
  loading: ReactNode;
}) {
  const cards = useQuery({
    queryKey: ["deleted"],
    queryFn: async (): Promise<DeletedCard[]> => (await changeDeleted({ action: "list" })).json(),
    gcTime: 0,
  });
  const restoring = useMutation({
    mutationFn: (eventId: string) => changeDeleted({ action: "restore", eventId }),
    onSuccess: refresh,
    onSettled: () => cards.refetch(),
  });
  if (cards.isError && !cards.data) return <Button variant="ghost" onClick={() => void cards.refetch()}>再読み込み</Button>;
  return (
    <Crossfade pending={!cards.data} loading={loading}>
      <p role="status" className="mb-2 text-sm text-subtle empty:hidden">{restoring.error?.message}</p>
      {cards.data?.length === 0 && <p className="py-8 text-center text-subtle">削除したカードはありません。</p>}
      <ul className="grid gap-2">
        {cards.data?.map((card) => (
          <li key={card.eventId} className="flex items-start gap-2 rounded-panel bg-surface p-3">
            <div className="min-w-0 flex-1">
              <p className="font-card text-lg leading-snug wrap-anywhere"><Japanese text={clean(card.ja)} /></p>
              <p className="mt-1 font-card text-oak empty:hidden"><Japanese text={clean(card.target)} /></p>
              <time className="text-sm text-subtle">{new Date(card.at).toLocaleDateString("ja-JP", { dateStyle: "medium" })}に削除</time>
            </div>
            <Button size="sm" variant="ghost" disabled={restoring.isPending}
              onClick={() => smoothly(() => restoring.mutate(card.eventId))}>
              元に戻す
            </Button>
          </li>
        ))}
      </ul>
    </Crossfade>
  );
}
