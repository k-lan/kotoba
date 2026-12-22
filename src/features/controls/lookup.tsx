import { useState } from "react";
import { BookOpenIcon } from "@phosphor-icons/react/BookOpen";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import { skillName, type Insight, type WordDetail } from "../../contracts.ts";
import { Button, smoothly, WordPopover } from "../../ui.tsx";
import { Japanese, useWordMeaning, WordCard } from "../../words.tsx";

interface Actions {
  dictionary: (term: string) => void;
  track: (kind: string, detail: readonly string[]) => void;
  examples: (term: string, reading: string) => Promise<Insight>;
  pronounce: (name: string, report: (message: string) => void) => Promise<void>;
}

function Pitch({ reading, accent }: { reading: string; accent: string }) {
  const mora = reading.match(/[ぁ-ゖァ-ヺー][ゃゅょャュョァィゥェォ]?/gu) ?? [];
  const patterns = new Set<number>();
  for (const tag of accent.split(",")) {
    const drop =
      tag === "h"
        ? 0
        : tag === "a"
          ? 1
          : tag === "o"
            ? mora.length
            : /^[kn]\d+$/.test(tag)
              ? Number(tag.slice(1))
              : -1;
    if (drop >= 0 && drop <= mora.length) patterns.add(drop);
  }
  if (!patterns.size || mora.join("") !== reading) return <span>{reading}</span>;
  return (
    <>
      {Array.from(patterns, (drop) => (
        <span key={drop} className="flex items-center gap-2 text-lg">
          <span>
            {mora.map((part, i) => {
              const high = drop === 1 ? i === 0 : i > 0 && (!drop || i < drop);
              return (
                <span
                  key={i}
                  className={high ? "border-t-2 border-oak" : "border-b-2 border-oak/50"}
                >
                  {part}
                </span>
              );
            })}
          </span>
          <span
            className="rounded-full bg-oak/10 px-2 font-sans text-xs text-oak"
            aria-label={"アクセント型 " + drop}
          >
            {drop}
          </span>
        </span>
      ))}
    </>
  );
}

export function Lookup({
  detail,
  actions,
  container,
  anchor,
  range,
  dismiss,
}: {
  detail: WordDetail;
  actions: Actions;
  container: HTMLElement;
  anchor: HTMLElement;
  range: Range | undefined;
  dismiss: () => void;
}) {
  const [word = "", known = "", accent = "", , clip = "", base, pos, form, surfaceReading] = detail;
  const [message, report] = useState("");
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<Insight | "loading" | "error">();
  const term = (base?.trim() || word.trim() || known).trim();
  const entry = useWordMeaning(term, known);
  const reading = known || entry.data?.reading || "";
  return (
    <WordPopover anchor={range ?? anchor} container={container} close={dismiss}>
      <div
        ref={() => {
          const observer = new IntersectionObserver((entries) => {
            if (!entries[0]?.isIntersecting) dismiss();
          });
          observer.observe(anchor);
          return () => observer.disconnect();
        }}
      >
        <WordCard
          word={word}
          base={base}
          reading={reading && (accent || reading !== word) && <Pitch reading={reading} accent={accent} />}
          note={pos && pos + (form ? " · " + form : "") + (surfaceReading && surfaceReading !== reading ? " · " + surfaceReading : "")}
          meaning={entry.isPending ? undefined : entry.data?.meaning ?? null}
          failed={entry.isError}
          actions={<>
            {clip && (
              <Button
                aria-label="発音を再生"
                size="icon"
                aria-busy={loading}
                disabled={loading}
                className="motion-safe:aria-busy:animate-pulse"
                onClick={async () => {
                  actions.track("pronounce", detail);
                  setLoading(true);
                  try { await actions.pronounce(clip, report); }
                  finally { setLoading(false); }
                }}
              >
                <SpeakerHighIcon size={21} />
              </Button>
            )}
            {term && <Button size="icon" aria-label={term + "を辞書で調べる"} onClick={() => actions.dictionary(term)}>
              <BookOpenIcon size={21} />
            </Button>}
          </>}
        >
          {message && (
            <span role="status" className={loading ? "sr-only" : "ui-enter text-sm text-subtle"}>
              {message}
            </span>
          )}
          <Button
            className="min-h-9 w-fit px-3 text-sm text-oak"
            aria-expanded={!!info}
            disabled={info === "loading"}
            onClick={() => {
              if (info) return smoothly(() => setInfo(undefined));
              smoothly(() => setInfo("loading"));
              actions.track("examples", [word, reading, ...detail.slice(2)]);
              void actions.examples(term, reading).then((result) => smoothly(() => setInfo(result)), () => smoothly(() => setInfo("error")));
            }}
          >
            {info ? "閉じる" : "用例・履歴"}
          </Button>
          {info && (
            <div className="grid gap-2 text-sm" role="status">
              {info === "loading" ? (
                "読み込み中…"
              ) : info === "error" ? (
                "取得できませんでした"
              ) : (
                <>
                  {info.history.map((h) => (
                    <p key={h.skill} className="text-subtle">
                      {skillName(h.skill)}　正解 {h.passed} / {h.total}
                    </p>
                  ))}
                  {!info.examples.length && !info.history.length && "記録なし"}
                  {info.examples.map((e) => (
                    <p
                      key={e.sentence}
                      className="border-t border-ink/10 pt-2 text-lg wrap-anywhere"
                    >
                      <Japanese text={e.sentence} />
                    </p>
                  ))}
                </>
              )}
            </div>
          )}
        </WordCard>
      </div>
    </WordPopover>
  );
}
