import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input } from "../../ui.tsx";
import { label, normalize, wordsQuery } from "./data.ts";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/BookmarkSimple";
import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { FileArrowUpIcon } from "@phosphor-icons/react/FileArrowUp";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/Plus";
import { SparkleIcon } from "@phosphor-icons/react/Sparkle";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { XIcon } from "@phosphor-icons/react/X";
import { directory, expressionsQuery, key, post, type Entry, type Term } from "./directory.ts";

const styleLabels = {casual:"タメ口",polite:"丁寧語",alternative:"別の言い方"};
const primary = "max-[350px]:px-2 text-sm";
const muted = "min-h-11 px-2 text-sm text-neutral-300 hover:text-white";
const field = "w-full rounded-xl bg-white/5 p-3 text-base outline-emerald-200 placeholder:text-neutral-500";
const date = new Intl.DateTimeFormat("ja-JP",{month:"short",day:"numeric"});

function matches(entry:Entry, query:string) {
  return !query || [entry.english,entry.context,entry.notes,
    ...entry.suggestions?.alternatives.flatMap(a => [a.ja,a.nuance]) ?? [],
    ...entry.suggestions?.terms.flatMap(t => [t.word,t.reading,t.meaning]) ?? [],
  ].some(s => normalize(s).includes(query));
}

function Composer({busy,save}:{busy:boolean;save:(form:HTMLFormElement,generate:boolean) => void}) {
  return <form onSubmit={event => { event.preventDefault(); save(event.currentTarget,true); }} className="mb-4 grid gap-2 rounded-2xl border border-white/10 bg-black/20 p-3">
    <fieldset disabled={busy} className="grid min-w-0 gap-2">
      <textarea name="english" required maxLength={1500} rows={2} lang="en" aria-label="言いたかったこと（英語）"
        className="field-sizing-content min-h-18 w-full resize-none px-1 py-2 text-lg outline-emerald-200 placeholder:text-neutral-500"
        placeholder="What did you want to say?"/>
      <Input name="context" maxLength={1000} aria-label="場面・相手" className={field} placeholder="場面・相手（任意）"/>
      <details>
        <summary className="cursor-pointer px-1 py-2 text-sm text-subtle">手元の日本語を追加</summary>
        <textarea name="notes" maxLength={2000} rows={2} aria-label="日本語のメモ" className={field} placeholder="一行に一つずつ"/>
      </details>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={muted} onClick={e => { if (e.currentTarget.form) save(e.currentTarget.form,false); }}>保存のみ</button>
        <Button type="submit" variant="default" className={primary}><SparkleIcon size={17}/>保存して提案を見る</Button>
      </div>
      <p className="text-xs leading-relaxed text-subtle">提案を受け取るときだけ、このメモの内容を Claude（Anthropic） に送ります。</p>
    </fieldset>
  </form>;
}

function TermText({term}:{term:Pick<Term,"word"|"reading"|"meaning">}) {
  return <span className="min-w-0 flex-1 text-left">
    <span>{term.word}</span>
    {term.reading !== term.word && <span className="ml-2 text-sm text-subtle">{term.reading}</span>}
    <span className="block text-sm text-subtle" lang="en">{term.meaning}</span>
  </span>;
}

export default function Expressions() {
  const client = useQueryClient();
  const history = useQuery(expressionsQuery);
  const vocabulary = useQuery(wordsQuery);
  const entries = history.data ?? [];
  const draftId = useRef(crypto.randomUUID());
  const { mutate:run, isPending:busy } = useMutation({
    mutationFn:(action:() => Promise<void>) => action(),
    onMutate:() => setMessage(""),
    onError:(error) => setMessage(error instanceof TypeError ? "通信できませんでした。もう一度お試しください。" : error.message),
    onSettled:() => client.invalidateQueries({queryKey:expressionsQuery.queryKey}),
  });
  const [message,setMessage] = useState("");
  const [practice,setPractice] = useState(false);
  const [adding,setComposing] = useState(false);
  const composing = adding || !entries.length;
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState("");
  const [expanded,setExpanded] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const {terms,candidates} = useMemo(() => directory(vocabulary.data?.bySpelling ?? new Map(),entries),[vocabulary.data,entries]);
  const search = normalize(query.trim());
  const visible = entries.filter(e => selected ? e.suggestions?.terms.some(t => key(t) === selected) : matches(e,search));

  function showList(id:string) {
    setPractice(false);
    setQuery("");
    setSelected("");
    setExpanded(id);
    setComposing(false);
    panel.current?.scrollTo(0,0);
  }

  async function generate(id:string) {
    setMessage("保存済み · Claude が表現を考えています…");
    await post("generate",{id});
    setMessage("");
  }

  function save(form:HTMLFormElement, suggest:boolean) {
    const data = new FormData(form);
    const value = (name:string) => String(data.get(name) ?? "").trim();
    const entry = {id:draftId.current,english:value("english"),context:value("context"),notes:value("notes")};
    if (!entry.english) { setMessage("言いたかったことを英語で入力してください。"); return; }
    void run(async () => {
      await post("save",{entries:[entry]});
      form.reset();
      draftId.current = crypto.randomUUID();
      if (suggest) await client.invalidateQueries({queryKey:expressionsQuery.queryKey});
      showList(entry.id);
      if (suggest) await generate(entry.id);
    });
  }

  async function importFile(source:File) {
    if (source.size > 131000) throw new Error("ファイルが大きすぎます。");
    let records:unknown;
    try { records = JSON.parse(await source.text()); } catch { throw new Error("JSON ファイルを確認してください。"); }
    const {added}:{added:number} = await (await post("save",{entries:records})).json();
    showList("");
    setExpanded(undefined);
    setMessage(added+"件を追加しました。");
  }

  async function toggle(entry:Entry, index:number, focus:boolean) {
    await post("focus",{id:entry.id,index,focus});
  }

  async function remove(entry:Entry) {
    await post("delete",{id:entry.id});
    showList("");
  }

  function renderEntry(entry:Entry) {
    const open = (expanded ?? visible[0]?.id) === entry.id;
    const {suggestions} = entry;
    return <li key={entry.id} className="py-1 wrap-anywhere">
      <button className="flex w-full items-center gap-2 py-3 text-left" aria-expanded={open} onClick={() => setExpanded(open ? "" : entry.id)}>
        <span lang="en" className="flex-1 font-medium">{entry.english}</span>
        <span className="shrink-0 text-xs text-subtle">{date.format(entry.created)}</span>
        <CaretDownIcon className={open ? "rotate-180 text-mint" : "text-subtle"}/>
      </button>
      {open && <div className="pb-2">
        {entry.context && <p className="mb-3 text-sm text-subtle">{entry.context}</p>}
        {entry.notes && <div className="mb-4 border-l-2 border-white/20 pl-3">
          <h3 className="mb-1 text-xs text-subtle">自分のメモ</h3>
          <p className="text-lg leading-relaxed whitespace-pre-line">{entry.notes}</p>
        </div>}
        {suggestions && <>
          <div className="grid gap-4 rounded-2xl bg-white/5 p-4">
            {suggestions.alternatives.map((a,i) => <div key={a.ja}>
              <div className="mb-1 text-xs font-medium text-mint">{a.style ? styleLabels[a.style] : "0"+(i+1)}</div>
              <p className="text-xl leading-relaxed">{a.ja}</p>
              <p className="mt-1 text-sm text-subtle" lang="en">{a.nuance}</p>
            </div>)}
          </div>
          <h3 className="mt-5 mb-1 text-sm text-neutral-300">言えなかった単語・文型を選択</h3>
          {suggestions.terms.map((term,i) => <button key={i} disabled={busy} aria-pressed={term.focus}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5 aria-pressed:bg-emerald-200/5"
            onClick={() => run(() => toggle(entry,i,!term.focus))}>
            <BookmarkSimpleIcon size={19} weight={term.focus ? "fill" : "regular"} className={term.focus ? "text-mint" : "text-subtle"}/>
            <TermText term={term}/>
            <span className="text-xs text-subtle">{label(terms.get(key(term))?.status ?? "")}</span>
          </button>)}
        </>}
        <div className="mt-2 flex items-center">
          {!suggestions && <Button variant="default" className={primary} disabled={busy} onClick={() => run(() => generate(entry.id))}><SparkleIcon/>提案を見る</Button>}
          <button aria-label="メモを削除" disabled={busy} className="ml-auto grid size-11 place-items-center rounded-full text-subtle hover:text-red-300"
            onClick={() => { if (confirm("このメモと提案を削除しますか？")) void run(() => remove(entry)); }}><TrashIcon size={18}/></button>
        </div>
      </div>}
    </li>;
  }

  if (history.isPending) return <p role="status">読み込み中…</p>;
  if (history.isError && !history.data) return <Button onClick={() => void history.refetch()}>表現を再読み込み</Button>;
  return <section aria-label="言えなかった表現" className="mx-auto flex h-full max-w-3xl flex-col">
    <div className="flex items-center gap-2">
      <h2 id="expressionsTitle" className="mr-auto font-semibold text-balance sm:text-xl">言いたかったけど、言えなかったリスト</h2>
    </div>
    <div className="flex items-center gap-4 border-b border-white/10 text-sm">
      {["リスト "+entries.length,"練習候補 "+candidates.length].map((title,i) => <button key={i} aria-pressed={practice === !!i}
        className="min-h-12 border-b-2 border-transparent text-subtle aria-pressed:border-emerald-200 aria-pressed:text-mint"
        onClick={() => { setPractice(!!i); setSelected(""); setQuery(""); panel.current?.scrollTo(0,0); }}>{title}</button>)}
      {!practice && !!entries.length && <button className="ml-auto flex min-h-11 items-center gap-1 text-mint" aria-expanded={composing}
        onClick={() => { setComposing(!composing); panel.current?.scrollTo(0,0); }}>
        {composing ? "折りたたむ" : <><PlusIcon/>追加</>}
      </button>}
    </div>
    <p role="status" className="bg-emerald-200/10 px-4 py-2 text-sm text-mint empty:hidden">{message}</p>
    <div ref={panel} className="overflow-y-auto overscroll-contain py-4">
      <div hidden={practice || !composing}><Composer busy={busy} save={save}/></div>
      {vocabulary.error && <Button variant="ghost" onClick={() => void vocabulary.refetch()}>単語帳を再読み込み</Button>}
      {practice ? <>
        <p className="mb-3 text-sm leading-relaxed text-subtle">選択回数が多い順に、同じ回数ならメモの多い順に表示します。習得済み・対象外の単語は選択した場合のみ表示します。</p>
        {!candidates.length && <p className="py-6 text-center text-sm text-subtle">練習候補はまだありません。</p>}
        {candidates.map(term => <button key={key(term)} className="flex w-full items-center gap-3 border-b border-white/10 py-3 wrap-anywhere hover:bg-white/5"
          onClick={() => {
            const k = key(term);
            showList(entries.find(e => e.suggestions?.terms.some(t => key(t) === k))?.id ?? "");
            setSelected(k);
          }}>
          <TermText term={term}/>
          <span className="text-right text-xs leading-relaxed text-subtle">
            {!!term.marked && <span className="block text-mint">選択 {term.marked}回</span>}
            {label(term.status) && label(term.status)+" · "}{term.count}件
          </span>
        </button>)}
      </> : <>
        {selected ? <button className="flex min-h-11 items-center gap-2 text-mint" onClick={() => setSelected("")}>{terms.get(selected)?.word} · {visible.length}件 <XIcon/></button>
          : !!entries.length && <label className="mb-2 flex items-center gap-2 rounded-xl bg-white/5 px-3">
            <MagnifyingGlassIcon className="text-subtle"/>
            <input className="min-h-11 min-w-0 flex-1 outline-emerald-200" type="search" aria-label="表現を検索" placeholder="英語・日本語・読みで検索" value={query} onChange={e => setQuery(e.target.value)}/>
          </label>}
        <ul className="divide-y divide-white/10">{visible.map(renderEntry)}</ul>
        {!visible.length && <p className="my-6 text-center text-sm text-subtle">{busy ? "読み込み中…" : entries.length ? "該当するメモはありません。" : "保存したメモがここに並びます。"}</p>}
        <input type="file" hidden ref={file} accept=".json,application/json" onChange={e => {
          const source = e.target.files?.[0];
          e.target.value = "";
          if (source) void run(() => importFile(source));
        }}/>
        <button className="mx-auto mt-2 flex min-h-11 items-center gap-2 text-sm text-subtle" disabled={busy} onClick={() => file.current?.click()}><FileArrowUpIcon size={18}/>JSON を読み込む</button>
      </>}
    </div>
  </section>;
}
