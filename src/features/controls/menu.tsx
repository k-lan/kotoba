import { useState, type ReactNode } from "react";
import {
  ArrowClockwiseIcon,
  BookOpenIcon,
  ChartBarIcon,
  DotsThreeIcon,
  DeviceMobileIcon,
  SignOutIcon,
  SpeakerHighIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Panel,
  WordPopover,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./primitives.tsx";

interface Insight {
  examples: { sentence: string }[];
  history: { skill: string; total: number; passed: number }[];
}
interface Actions {
  dictionary: (term: string) => void;
  track: (kind: string, detail: readonly string[]) => void;
  examples: (term: string, reading: string) => Promise<Insight>;
  stats: () => void;
  refresh: () => void;
  logout: (() => void) | undefined;
  shake: ((enable: boolean) => Promise<boolean>) | undefined;
  pronounce: (name: string, report: (message: string) => void) => void;
  enabled: boolean | null;
  toggle: (value: boolean | null) => void;
}

export function Menu({ actions }: { actions: Actions }) {
  const { enabled: shake, toggle: setShake } = actions;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id="menu" size="icon" aria-label="メニュー">
          <DotsThreeIcon size={26} weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={12}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="w-60 rounded-2xl border-white/10 bg-neutral-900/95 p-1.5 text-white backdrop-blur-xl duration-150 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3 [&_[role=menuitem]]:rounded-xl"
      >
        <DropdownMenuItem id="statsButton" onSelect={actions.stats}>
          <ChartBarIcon />
          統計
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.refresh}>
          <ArrowClockwiseIcon />
          復習リストを更新
        </DropdownMenuItem>
        {actions.shake && (
          <DropdownMenuItem
            id="shake"
            disabled={shake === null}
            onSelect={async (event) => {
              event.preventDefault();
              const enabled = !shake;
              setShake((await actions.shake?.(enabled)) ? enabled : null);
            }}
          >
            <DeviceMobileIcon />
            {shake === null ? "センサーを利用できません" : "振って取り消す"}
            <span className="ml-auto text-neutral-400">{shake === null ? "" : shake ? "オン" : "オフ"}</span>
          </DropdownMenuItem>
        )}
        {actions.logout && <DropdownMenuSeparator />}
        {actions.logout && <DropdownMenuItem onSelect={actions.logout} className="text-red-300">
          <SignOutIcon />
          ログアウト
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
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
                  className={high ? "border-t-2 border-emerald-300" : "border-b-2 border-emerald-300/50"}
                >
                  {part}
                </span>
              );
            })}
          </span>
          <span
            className="rounded-md bg-emerald-300/10 px-1.5 font-sans text-xs text-emerald-200"
            aria-label={"アクセント型 " + drop}
          >
            {drop}
          </span>
        </span>
      ))}
    </>
  );
}

const useShirabe =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function Lookup({
  detail,
  actions,
  container,
  anchor,
  dismiss,
}: {
  detail: readonly string[];
  actions: Actions;
  container: HTMLElement;
  anchor: HTMLElement;
  dismiss: () => void;
}) {
  const [word, reading = "", accent = "", , clip = "", base, pos, form, surfaceReading] = detail;
  const [message, report] = useState("");
  const [info, setInfo] = useState<Insight | "loading" | "error">();
  const term = (base?.trim() || word?.trim() || reading).trim();
  const query = encodeURIComponent(term);
  const web = "https://jisho.org/search/" + query;
  const dictionary = useShirabe ? "Shirabe Jisho" : "Jisho.org";
  return (
    <WordPopover anchor={anchor} container={container} close={dismiss}>
      <div className="grid min-w-0 gap-2">
        <div className="flex items-center gap-4">
          <div
            ref={() => {
              const observer = new IntersectionObserver((entries) => {
                if (!entries[0]?.isIntersecting) dismiss();
              });
              observer.observe(anchor);
              return () => observer.disconnect();
            }}
            className="grid min-w-0 gap-2.5 wrap-anywhere"
            lang="ja"
          >
            <div className="font-serif text-2xl">
              {useShirabe && term ? (
                <a
                  onClick={() => actions.track("dictionary", detail)}
                  href={web}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={word + "をJisho.orgで調べる"}
                >
                  {word}
                </a>
              ) : (
                word
              )}
              {base && <span className="ml-3 text-lg text-neutral-400">{base}</span>}
            </div>
            {reading && (accent || reading !== word) && <Pitch reading={reading} accent={accent} />}
            {pos && (
              <p className="text-xs text-neutral-400">
                {pos}
                {form && " · " + form}
                {surfaceReading && surfaceReading !== reading && " · " + surfaceReading}
              </p>
            )}
            {message && (
              <span role="status" className="text-sm text-neutral-400">
                {message}
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
            {clip && (
              <Button
                aria-label="発音を再生"
                size="icon"
                onClick={() => {
                  actions.track("pronounce", detail);
                  actions.pronounce(clip, report);
                }}
              >
                <SpeakerHighIcon size={21} />
              </Button>
            )}
            {term && <Button size="icon" aria-label={term + "を辞書で調べる"} onClick={() => actions.dictionary(term)}>
              <BookOpenIcon size={21} />
            </Button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {term && (
            <a
              onClick={() => actions.track("dictionary", detail)}
              href={useShirabe ? "shirabelookup://search?w=" + query : web}
              target={useShirabe ? undefined : "_blank"}
              rel="noopener noreferrer"
              title={dictionary + "で調べる"}
              aria-label={term + "を" + dictionary + "で調べる"}
              className="order-last text-xs text-neutral-400 underline underline-offset-4"
            >
              {dictionary} ↗
            </a>
          )}
          <Button
            className="min-h-9 w-fit px-3 text-sm text-emerald-200"
            aria-expanded={!!info}
            disabled={info === "loading"}
            onClick={() => {
              if (info) return setInfo(undefined);
              setInfo("loading");
              actions.track("examples", detail);
              void actions.examples(term, reading).then(setInfo, () => setInfo("error"));
            }}
          >
            {info ? "閉じる" : "用例・履歴"}
          </Button>
        </div>
        {info && (
          <div className="grid gap-2 text-sm" role="status">
            {info === "loading" ? (
              "読み込み中…"
            ) : info === "error" ? (
              "取得できませんでした"
            ) : (
              <>
                {info.history.map((h) => (
                  <p key={h.skill} className="text-neutral-400">
                    {h.skill === "listening" ? "聞き取り" : "読解"}　正解 {h.passed} / {h.total}
                  </p>
                ))}
                {!info.examples.length && !info.history.length && "記録なし"}
                {info.examples.map((e) => (
                  <p
                    key={e.sentence}
                    className="border-t border-white/10 pt-2 font-serif text-lg wrap-anywhere"
                  >
                    {e.sentence}
                  </p>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </WordPopover>
  );
}

export function Dialog({
  id,
  title,
  children,
  close,
}: {
  id: "statistics" | "words" | "dictionary";
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  return (
    <Panel.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Panel.Portal>
        <Panel.Overlay className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm" />
        <Panel.Content
          id={id}
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (document.querySelector('[data-slot="word-popover"]')) e.preventDefault();
          }}
          className="fixed top-1/2 left-1/2 z-40 [&#dictionary]:w-[min(96%,600px)] [&#dictionary]:max-h-[94dvh] [&#dictionary]:p-4 max-h-[85dvh] w-[min(94%,450px)] -translate-1/2 overflow-auto overscroll-contain rounded-3xl bg-neutral-900 p-5 text-neutral-100 outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
        >
          <Panel.Close
            id={id === "words" ? "exitWords" : id === "dictionary" ? "closeDictionary" : "closeStats"}
            aria-label="閉じる"
            className="float-right grid size-11 place-items-center rounded-full hover:bg-white/10"
          >
            <XIcon size={20} />
          </Panel.Close>
          <Panel.Title className="mb-4 text-xl leading-11 font-semibold">{title}</Panel.Title>
          {children}
        </Panel.Content>
      </Panel.Portal>
    </Panel.Root>
  );
}
