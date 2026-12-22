import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Crossfade, Input, smoothly } from "../../ui.tsx";
import { label, normalize, wordsQuery } from "./data.ts";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/BookmarkSimple";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { FileArrowUpIcon } from "@phosphor-icons/react/FileArrowUp";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/Plus";
import { SparkleIcon } from "@phosphor-icons/react/Sparkle";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { XIcon } from "@phosphor-icons/react/X";
import { directory, expressionsQuery, key, post, type Entry, type Term } from "./directory.ts";
import { ExpressionsLoading } from "./loading.tsx";
import { readSentence } from "./lexicon.ts";

type Lookup = (detail: readonly string[], anchor: HTMLElement) => void;

const styleLabels = { casual: "タメ口", polite: "丁寧語", alternative: "別の言い方" };
const field = "w-full rounded-panel bg-canvas p-3 text-base outline-oak placeholder:text-subtle";
const tab =
  "min-h-9 rounded-full px-3.5 text-sm text-subtle hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink";
const word = "rounded-inner hover:bg-ink/10 focus-visible:bg-ink/10 active:bg-oak/20";
const heading = "mb-1 text-xs font-medium text-oak";
const date = new Intl.DateTimeFormat("ja-JP", { month: "short", day: "numeric" });

function matches(entry: Entry, query: string) {
  return (
    !query ||
    [
      entry.english,
      entry.context,
      entry.notes,
      ...(entry.suggestions?.alternatives.flatMap((a) => [a.ja, a.nuance]) ?? []),
      ...(entry.suggestions?.terms.flatMap((t) => [t.word, t.reading, t.meaning]) ?? []),
    ].some((s) => normalize(s).includes(query))
  );
}

function Composer({ busy, save }: { busy: boolean; save: (form: HTMLFormElement, generate: boolean) => void }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(event.currentTarget, true);
      }}
      className="mb-6 rounded-panel bg-surface p-4"
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-2">
        <textarea
          name="english"
          required
          maxLength={1500}
          rows={2}
          lang="en"
          aria-label="言いたかったこと（英語）"
          className="field-sizing-content min-h-18 w-full resize-none px-1 py-1 text-lg outline-none placeholder:text-subtle"
          placeholder="What did you want to say?"
        />
        <Input name="context" maxLength={1000} aria-label="場面・相手" className={field} placeholder="場面・相手" />
        <textarea
          name="notes"
          maxLength={2000}
          rows={1}
          aria-label="日本語のメモ"
          className={field + " field-sizing-content resize-none"}
          placeholder="手元の日本語"
        />
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="ghost"
            className="text-sm"
            onClick={(e) => {
              if (e.currentTarget.form) save(e.currentTarget.form, false);
            }}
          >
            保存のみ
          </Button>
          <Button type="submit" variant="default" className="text-sm">
            <SparkleIcon size={17} />
            提案を見る
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

function TermText({ term }: { term: Pick<Term, "word" | "reading" | "meaning"> }) {
  return (
    <span className="block min-w-0 flex-1 text-left">
      <span className="font-card text-lg">{term.word}</span>
      {term.reading !== term.word && <span className="ml-2 text-sm text-subtle">{term.reading}</span>}
      <span className="block text-sm text-subtle" lang="en">
        {term.meaning}
      </span>
    </span>
  );
}

function Sentence({ text, lookup }: { text: string; lookup: Lookup }) {
  const parts = useQuery({ queryKey: ["sentence", text], queryFn: () => readSentence(text), staleTime: Infinity });
  return (parts.data ?? [{ text, detail: undefined }]).map(({ text, detail }, i) =>
    detail ? (
      <button key={i} className={"inline " + word} onClick={(event) => lookup(detail, event.currentTarget)}>
        {text}
      </button>
    ) : (
      text
    ),
  );
}

export default function Expressions({ leave, lookup }: { leave: () => void; lookup: Lookup }) {
  const client = useQueryClient();
  const history = useQuery(expressionsQuery);
  const vocabulary = useQuery(wordsQuery);
  const entries = history.data ?? [];
  const draftId = useRef(crypto.randomUUID());
  const { mutate: run, isPending: busy } = useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onMutate: () => note(""),
    onError: (error) =>
      note(error instanceof TypeError ? "通信できませんでした。もう一度お試しください。" : error.message),
    onSettled: () => client.invalidateQueries({ queryKey: expressionsQuery.queryKey }),
  });
  const [message, setMessage] = useState("");
  const note = (text: string) => smoothly(() => setMessage(text));
  const [practice, setPractice] = useState(false);
  const [adding, setComposing] = useState(false);
  const composing = adding || !entries.length;
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [opened, open] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { terms, candidates } = useMemo(
    () => directory(vocabulary.data?.bySpelling ?? new Map(), entries),
    [vocabulary.data, entries],
  );
  const search = normalize(query.trim());
  const visible = entries.filter((e) =>
    selected ? e.suggestions?.terms.some((t) => key(t) === selected) : matches(e, search),
  );
  const entry = entries.find((e) => e.id === opened);

  function show(id: string, term = "") {
    smoothly(() => {
      setPractice(false);
      setQuery("");
      setSelected(term);
      setComposing(false);
      open(id);
      panel.current?.scrollTo(0, 0);
    });
  }

  async function generate(id: string) {
    note("Claude が表現を考えています…");
    await post("generate", { id });
    note("");
  }

  function save(form: HTMLFormElement, suggest: boolean) {
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const draft = { id: draftId.current, english: value("english"), context: value("context"), notes: value("notes") };
    if (!draft.english) {
      note("言いたかったことを英語で入力してください。");
      return;
    }
    void run(async () => {
      await post("save", { entries: [draft] });
      form.reset();
      draftId.current = crypto.randomUUID();
      await client.invalidateQueries({ queryKey: expressionsQuery.queryKey });
      show(draft.id);
      if (suggest) await generate(draft.id);
    });
  }

  async function importFile(source: File) {
    if (source.size > 131000) throw new Error("ファイルが大きすぎます。");
    let records: unknown;
    try {
      records = JSON.parse(await source.text());
    } catch {
      throw new Error("JSON ファイルを確認してください。");
    }
    const { added }: { added: number } = await (await post("save", { entries: records })).json();
    show("");
    note(added + "件を追加しました。");
  }

  async function remove(id: string) {
    await post("delete", { id });
    show("");
  }

  if (history.isError && !history.data)
    return <Button onClick={() => void history.refetch()}>表現を再読み込み</Button>;

  const status = (
    <p role="status" className="mb-3 rounded-panel bg-surface px-4 py-2 text-sm text-ink empty:hidden">
      {message}
    </p>
  );

  const page = () => {
  if (entry) {
    const { suggestions } = entry;
    return (
      <section aria-label="言えなかった表現" className="flex h-full flex-col">
        <div className="flex items-center gap-3 pb-3">
          <Button size="icon" aria-label="リストに戻る" onClick={() => show("")}>
            <CaretLeftIcon size={18} />
          </Button>
          <nav aria-label="現在地" className="flex min-w-0 items-center gap-1.5 text-sm text-subtle">
            <button className="rounded-inner px-1 hover:text-ink" onClick={leave}>
              単語帳
            </button>
            <CaretRightIcon size={12} />
            <button className="rounded-inner px-1 hover:text-ink" onClick={() => show("")}>
              言えなかった表現
            </button>
          </nav>
          <Button
            aria-label="メモを削除"
            disabled={busy}
            variant="ghost"
            size="icon"
            className="ml-auto text-subtle hover:text-danger"
            onClick={() => {
              if (confirm("このメモと提案を削除しますか？")) void run(() => remove(entry.id));
            }}
          >
            <TrashIcon size={18} />
          </Button>
        </div>
        <div ref={panel} className="-mx-1 overflow-y-auto overscroll-contain px-1 pb-6 wrap-anywhere">
          <h1 lang="en" className="mt-2 text-2xl leading-snug font-semibold">
            {entry.english}
          </h1>
          <p className="mt-2 mb-8 text-sm text-subtle">
            {date.format(entry.created)}
            {entry.context && " · " + entry.context}
          </p>
          {status}
          {entry.notes && (
            <div className="mb-8">
              <h2 className={heading}>自分のメモ</h2>
              <p className="font-card text-xl leading-relaxed whitespace-pre-line">
                <Sentence text={entry.notes} lookup={lookup} />
              </p>
            </div>
          )}
          {suggestions ? (
            <>
              <div className="ui-enter grid gap-8">
                {suggestions.alternatives.map((a, i) => (
                  <div key={a.ja}>
                    <h2 className={heading}>{a.style ? styleLabels[a.style] : "0" + (i + 1)}</h2>
                    <p className="font-card text-2xl leading-relaxed" lang="ja">
                      <Sentence text={a.ja} lookup={lookup} />
                    </p>
                    <p className="mt-2 max-w-prose text-sm leading-relaxed text-subtle" lang="en">
                      {a.nuance}
                    </p>
                  </div>
                ))}
              </div>
              <h2 className={heading + " mt-10"}>単語・文型</h2>
              <ul className="divide-y divide-ink/10">
                {suggestions.terms.map((term, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5">
                    <button
                      className={"min-w-0 flex-1 px-1 py-0.5 " + word}
                      onClick={(event) => lookup([term.word, term.reading], event.currentTarget)}
                    >
                      <TermText term={term} />
                    </button>
                    <span className="text-xs text-leaf">{label(terms.get(key(term))?.status ?? "")}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      aria-pressed={term.focus}
                      aria-label="練習候補"
                      className={term.focus ? "text-oak" : "text-subtle"}
                      onClick={() => run(async () => void (await post("focus", { id: entry.id, index: i, focus: !term.focus })))}
                    >
                      <BookmarkSimpleIcon size={19} weight={term.focus ? "fill" : "regular"} />
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Button variant="default" className="text-sm" disabled={busy} onClick={() => run(() => generate(entry.id))}>
              <SparkleIcon size={17} />
              提案を見る
            </Button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="言えなかった表現" className="flex h-full flex-col">
      <div className="flex items-center gap-3 pb-3">
        <Button size="icon" aria-label="単語帳に戻る" onClick={leave}>
          <CaretLeftIcon size={18} />
        </Button>
        <h1 className="text-lg leading-5.5 font-semibold">言えなかった表現</h1>
        {!!entries.length && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto gap-1 text-oak"
            aria-expanded={composing}
            onClick={() => smoothly(() => {
              setPractice(false);
              setComposing(!composing);
              panel.current?.scrollTo(0, 0);
            })}
          >
            {composing ? <XIcon /> : <PlusIcon />}
            {composing ? "閉じる" : "追加"}
          </Button>
        )}
      </div>
      {!!entries.length && (
        <div className="flex items-center gap-1 pb-3">
          {["リスト", "練習候補"].map((title, i) => (
            <Button
              key={title}
              aria-pressed={practice === !!i}
              variant="row"
              size="none"
              className={tab}
              onClick={() => smoothly(() => {
                setPractice(!!i);
                setSelected("");
                setQuery("");
                setComposing(false);
                panel.current?.scrollTo(0, 0);
              })}
            >
              {title}
              <span className="ml-1.5 text-subtle">{i ? candidates.length : entries.length}</span>
            </Button>
          ))}
        </div>
      )}
      {status}
      <div ref={panel} className="-mx-1 overflow-y-auto overscroll-contain px-1 pb-4">
        {!practice && composing && <Composer busy={busy} save={save} />}
        {vocabulary.error && (
          <Button variant="ghost" onClick={() => void vocabulary.refetch()}>
            単語帳を再読み込み
          </Button>
        )}
        {practice ? (
          <>
            {!candidates.length && <p className="py-6 text-center text-sm text-subtle">練習候補はまだありません。</p>}
            <ul className="divide-y divide-ink/10">
              {candidates.map((term) => (
                <li key={key(term)}>
                  <Button
                    variant="row"
                    size="none"
                    className="w-full gap-3 px-2 py-3 wrap-anywhere"
                    onClick={() => show("", key(term))}
                  >
                    <TermText term={term} />
                    <span className="text-right text-xs leading-relaxed text-subtle">
                      {label(term.status) && <span className="block text-leaf">{label(term.status)}</span>}
                      {term.count}件
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            {selected ? (
              <Button variant="secondary" size="sm" className="mb-2 rounded-full" onClick={() => smoothly(() => setSelected(""))}>
                {terms.get(selected)?.word}
                <XIcon />
              </Button>
            ) : (
              !!entries.length && (
                <label className="mb-2 flex items-center gap-2 rounded-full bg-surface px-4 -outline-offset-[1.5px] outline-oak focus-within:outline-[1.5px]">
                  <MagnifyingGlassIcon className="text-subtle" />
                  <input
                    className="min-h-11 min-w-0 flex-1 outline-none placeholder:text-subtle"
                    type="search"
                    aria-label="表現を検索"
                    placeholder="英語・日本語・読み"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )
            )}
            <ul className="divide-y divide-ink/10">
              {visible.map((item) => (
                <li key={item.id}>
                  <Button
                    variant="row"
                    size="none"
                    className="w-full items-start gap-4 px-2 py-3.5 wrap-anywhere"
                    onClick={() => show(item.id)}
                  >
                    <span className="min-w-0 flex-1">
                      <span lang="en" className="block font-medium">
                        {item.english}
                      </span>
                      <span lang="ja" className="mt-1 block truncate font-card text-subtle">
                        {item.suggestions?.alternatives[0]?.ja ?? item.notes.split("\n")[0]}
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-xs text-subtle">{date.format(item.created)}</span>
                  </Button>
                </li>
              ))}
            </ul>
            {!visible.length && !!entries.length && (
              <p className="my-6 text-center text-sm text-subtle">{busy ? "読み込み中…" : "該当するメモはありません。"}</p>
            )}
            <input
              type="file"
              hidden
              ref={file}
              accept=".json,application/json"
              onChange={(e) => {
                const source = e.target.files?.[0];
                e.target.value = "";
                if (source) void run(() => importFile(source));
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              className="mx-auto mt-4 flex w-fit text-subtle"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              <FileArrowUpIcon size={18} />
              JSON を読み込む
            </Button>
          </>
        )}
      </div>
    </section>
  );
  };
  return <Crossfade pending={history.isPending} loading={<ExpressionsLoading />} className="h-full">{!history.isPending && page()}</Crossfade>;
}
