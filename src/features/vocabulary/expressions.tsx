import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "@phosphor-icons/react";
import { api } from "../../contracts.ts";
import { Button, Input } from "../../ui.tsx";
import { post } from "./learning.ts";

type Entry = {
  id: string;
  english: string;
  context: string;
  notes: string;
  created: number;
  suggestions: { alternatives: { ja: string; nuance: string }[] } | null;
};

const key = ["expressions"];

function AddExpression({ close }: { close: () => void }) {
  const client = useQueryClient();
  const [id] = useState(() => crypto.randomUUID());
  const save = useMutation({
    mutationFn: (fields: FormData) =>
      post(api.expressions, {
        action: "save",
        entries: [{ id, ...Object.fromEntries(fields) }],
      }),
    onSuccess() {
      void client.invalidateQueries({ queryKey: key });
      close();
    },
  });
  return (
    <form
      className="grid gap-3 pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (!save.isPending) save.mutate(data);
      }}
    >
      <Input
        name="english"
        aria-label="言いたかったこと"
        placeholder="言いたかったことを英語で入力"
        autoFocus
        required
        pattern=".*\S.*"
        maxLength={1500}
      />
      <Input name="context" aria-label="場面" placeholder="どんな場面で？（任意）" maxLength={1000} />
      <Input name="notes" aria-label="メモ" placeholder="日本語の表現やメモ（任意）" maxLength={2000} />
      {save.isError && (
        <p role="alert" className="text-red-200">
          保存できませんでした。もう一度お試しください。
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={close} disabled={save.isPending}>
          キャンセル
        </Button>
        <Button variant="default" type="submit" disabled={save.isPending}>
          保存
        </Button>
      </div>
    </form>
  );
}

export default function Expressions() {
  const [adding, add] = useState(false);
  const [search, filter] = useState("");
  const entries = useQuery({
    queryKey: key,
    queryFn: () => post<Entry[]>(api.expressions, { action: "list" }),
  });
  const query = search.trim().toLowerCase();
  const results = entries.data?.filter((entry) =>
    [
      entry.english,
      entry.context,
      entry.notes,
      ...(entry.suggestions?.alternatives.map((item) => item.ja) ?? []),
    ].some((text) => text.toLowerCase().includes(query)),
  );
  return (
    <section aria-label="言えなかった表現">
      {adding ? (
        <AddExpression
          close={() => {
            add(false);
            filter("");
          }}
        />
      ) : (
        <div className="flex gap-3 pb-4">
          <Input
            type="search"
            aria-label="表現を検索"
            placeholder="表現を検索"
            value={search}
            onChange={(event) => filter(event.target.value)}
          />
          <Button variant="default" onClick={() => add(true)}>
            <PlusIcon />
            追加
          </Button>
        </div>
      )}
      {entries.isPending && <p role="status">読み込み中…</p>}
      {entries.isError && (
        <Button variant="ghost" onClick={() => void entries.refetch()}>
          表現を再読み込み
        </Button>
      )}
      {results?.length === 0 && !adding && (
        <p className="py-10 text-center text-sm text-subtle">
          {search ? "該当する表現はありません。" : "言いたかったことを英語で書き留めましょう。"}
        </p>
      )}
      <ul className="divide-y divide-white/10">
        {results?.map((entry) => (
          <li key={entry.id} className="space-y-2 py-5 wrap-anywhere">
            <time className="text-sm text-subtle">{new Date(entry.created).toLocaleDateString("ja-JP")}</time>
            <h2 className="text-lg font-semibold">{entry.english}</h2>
            {entry.context && <p className="text-sm text-subtle">{entry.context}</p>}
            {entry.notes && <p className="whitespace-pre-line">{entry.notes}</p>}
            {entry.suggestions?.alternatives.map(({ ja, nuance }) => (
              <div key={ja} className="pt-2">
                <p className="text-mint">{ja}</p>
                <p className="text-sm text-subtle">{nuance}</p>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
