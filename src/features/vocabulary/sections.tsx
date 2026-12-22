import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Choices, RollingNumber } from "../../ui.tsx";
import { coverage } from "./coverage.ts";
import { expressionsQuery } from "./directory.ts";
import { useVocabulary } from "./queries.ts";

function Count({ name, value, reserve, failed, note }: {
  name: string;
  value: number | undefined;
  reserve: string;
  failed: boolean;
  note?: string;
}) {
  return (
    <>
      <strong className="font-card text-5xl leading-none font-normal text-subtle/50 tabular-nums transition-colors group-hover:text-subtle group-data-[state=on]:text-oak sm:text-6xl">
        <RollingNumber value={value} reserve={reserve} failed={failed} />
      </strong>
      <span className="text-left text-sm leading-snug">
        {name}
        {note && <span className="block text-xs font-normal text-subtle">{note}</span>}
      </span>
    </>
  );
}

export function Sections({ view, change }: { view: string; change: (view: string) => void }) {
  const { data, error, stats, variants, keys } = useVocabulary();
  const notes = useQuery(expressionsQuery);
  const { estimate, heard } = useMemo(() => coverage(data?.words ?? [], stats.data, keys), [data, stats.data, keys]);
  const ready = !!(data && stats.data && keys);
  return (
    <Choices
      label="表示"
      value={view}
      options={[
        {
          id: "words",
          word: <Count name="語彙" note={"聞き取り " + (ready ? heard.toLocaleString() : "–")} value={ready ? estimate : undefined} reserve="0,000"
            failed={!ready && !!(error || stats.error || variants.error)} />,
        },
        {
          id: "expressions",
          word: <Count name="言えなかった表現" value={notes.data?.length} reserve="00" failed={!notes.data && notes.isError} />,
        },
      ]}
      className="-ml-1 flex-wrap gap-x-4 gap-y-1 pb-3 sm:gap-x-8 compact:pb-1"
      itemClassName="group items-center gap-2 rounded-panel px-1 py-1 text-xs hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:text-ink"
      onChange={change}
    />
  );
}
