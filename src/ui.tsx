import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CheckIcon } from "@phosphor-icons/react/Check";
import { XIcon } from "@phosphor-icons/react/X";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type * as React from "react";
import { flushSync } from "react-dom";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  Switch as SwitchPrimitive,
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
  Dialog as DialogPrimitive,
  Popover,
  Select as SelectPrimitive,
  DropdownMenu as DropdownMenuPrimitive,
} from "radix-ui";

export function useWindowKey(handler: (event: KeyboardEvent) => void, capture = false) {
  const onKey = useEffectEvent(handler);
  useEffect(function listenForKeys() {
    const key = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", key, capture);
    return () => window.removeEventListener("keydown", key, capture);
  }, [capture]);
}

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function useExit(close: () => void) {
  const [open, setOpen] = useState(true);
  const state = useRef({ closing: false, done: false, close });
  state.current.close = close;
  const finish = useCallback(() => {
    if (!state.current.closing || state.current.done) return;
    state.current.done = true;
    state.current.close();
  }, []);
  const content = useCallback(() => finish, [finish]);
  function exit() {
    state.current.closing = true;
    setOpen(false);
    window.setTimeout(finish, 400);
  }
  function onOpenChange(next: boolean) {
    if (!next) exit();
  }
  return { root: { open, onOpenChange }, content };
}

export const wordButton = "rounded-inner hover:bg-ink/10 focus-visible:bg-ink/10 active:bg-oak/20";

export const rowHighlight =
  "relative isolate before:pointer-events-none before:absolute before:inset-y-0 before:-inset-x-2 before:-z-10 before:rounded-panel hover:before:bg-ink/5 [&>button]:hover:bg-transparent";

export function smoothly(update: () => void) {
  if (!("startViewTransition" in document) || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  const { ready } = document.startViewTransition(async () => {
    flushSync(update);
    await new Promise((resolve) => setTimeout(resolve));
  });
  ready.catch(() => undefined);
}

export function useSearchQuery(initial = "") {
  const [query, setQuery] = useState(initial);
  const latest = useRef(initial);
  const ask = (text: string, instantly = false) => {
    latest.current = text;
    if (instantly || !text === !query) setQuery(text);
    else smoothly(() => setQuery(latest.current));
  };
  const pair: [string, typeof ask] = [query, ask];
  return pair;
}

const weekdays = new Intl.DateTimeFormat("ja-JP", { weekday: "short", timeZone: "Asia/Tokyo" });
export const weekday = (daysAgo: number) => weekdays.format(Date.now() - daysAgo * 86400000);

export function pauseMedia() {
  for (const media of document.querySelectorAll("video, audio")) {
    if (media instanceof HTMLMediaElement) media.pause();
  }
}

export function fileSource(file: File) {
  return (node: HTMLMediaElement | HTMLImageElement | null) => {
    if (!node) return;
    const url = URL.createObjectURL(file);
    node.src = url;
    if (node instanceof HTMLImageElement) void node.decode().catch(() => undefined);
    return () => URL.revokeObjectURL(url);
  };
}

export function fadeCopies(selector: string) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    const { top, left, width, height } = element.getBoundingClientRect();
    if (!height) continue;
    const copy = element.cloneNode(true);
    if (!(copy instanceof HTMLElement)) continue;
    copy.inert = true;
    copy.setAttribute("data-copy", "");
    Object.assign(copy.style, { position: "fixed", top: top + "px", left: left + "px", width: width + "px", height: height + "px", margin: "0", pointerEvents: "none" });
    document.body.append(copy);
    copy.scrollTop = element.scrollTop;
    copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out" }).onfinish = () => copy.remove();
  }
}

export function Placeholder({ text, pending = true, children }: { text: string; pending?: boolean; children?: React.ReactNode }) {
  return (
    <span aria-hidden={pending} data-loaded={pending ? undefined : ""} className="skeleton-text">
      {pending ? text : <span className="ui-enter">{children}</span>}
    </span>
  );
}

export function Crossfade({ pending, loading, className = "", children }: {
  pending: boolean;
  loading: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [leaving, leave] = useState(pending);
  if (pending && !leaving) leave(true);
  return (
    <div className={"relative flow-root " + className}>
      {!pending && <div className={"ui-enter " + className}>{children}</div>}
      {(pending || leaving) && (
        <div
          key="loading"
          inert={!pending}
          className={pending ? className : "skeleton-exit"}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) leave(false);
          }}
        >
          {loading}
        </div>
      )}
    </div>
  );
}

export function RollingNumber({ value, reserve, failed = false }: { value: number | undefined; reserve: string; failed?: boolean }) {
  const text = value?.toLocaleString("ja-JP") ?? "0";
  const columns = text.padStart(reserve.length, reserve);
  return (
    <span className="relative inline-flex tabular-nums">
      {value !== undefined && <span className="sr-only">{text}</span>}
      {failed && <span className="ui-enter absolute right-0">—</span>}
      {Array.from(columns, (character, i) => {
        const place = columns.length - i;
        const hidden = failed || place > text.length ? " opacity-0" : "";
        const timing = { transitionDelay: (place - 1) * 60 + "ms" };
        return /\d/.test(character) ? (
          <span key={place} aria-hidden className={"digit" + hidden} style={timing}>
            <span className="roll" style={{ ...timing, translate: "0 -" + character + "0%" }}>
              {Array.from("0123456789", (digit) => <span key={digit} className="block">{digit}</span>)}
            </span>
          </span>
        ) : (
          <span key={place} aria-hidden className={"transition-opacity duration-300 motion-reduce:transition-none" + hidden}>{character}</span>
        );
      })}
    </span>
  );
}

export function Loading({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div role="status" aria-label="読み込み中…" className={className}>{children}</div>;
}

export function LoadingRows({ rows = 6, tall = false }: { rows?: number; tall?: boolean }) {
  return (
    <Loading className="max-h-full overflow-hidden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          <div className={"flex items-center gap-4 px-2 " + (tall ? "h-19" : "h-15")}>
            <span className={i % 2 ? "skeleton h-4 w-1/3" : "skeleton h-4 w-1/4"} />
            <span className="skeleton h-3 w-1/5" />
          </div>
        </div>
      ))}
    </Loading>
  );
}

export const topBar = "w-full shrink-0 items-center px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3 select-none sm:px-6";
export const topIcon = "text-oak hover:text-oak data-[state=open]:bg-ink/10";

const press = "motion-safe:enabled:active:scale-95";
const variants = {
  default: press + " bg-oak text-on-oak hover:opacity-90 active:opacity-80",
  secondary: press + " bg-surface text-ink hover:bg-track data-[state=open]:bg-track",
  ghost: press + " text-subtle hover:bg-ink/10 hover:text-ink",
  link: press + " text-oak underline-offset-4 hover:underline",
  row: "justify-start rounded-panel text-left font-normal whitespace-normal hover:bg-ink/5",
};
const sizes = {
  default: "min-h-11 px-4",
  sm: "min-h-9 px-3.5 text-sm",
  icon: "size-11",
  lg: "min-h-14 gap-3 px-6 font-semibold",
  none: "",
};
const toggle =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap text-subtle transition-colors hover:bg-ink/5 hover:text-ink data-[state=on]:bg-ink/8 data-[state=on]:text-oak";

export function Button({
  variant = "secondary",
  size = "default",
  className,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
}) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-oak/60",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function BackButton({ iconSize = 18, ...props }: React.ComponentProps<typeof Button> & { iconSize?: number }) {
  return <Button size="icon" {...props}><CaretLeftIcon size={iconSize} /></Button>;
}

export function ListRow({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <li className={rowHighlight}><Button variant="row" size="none" className={cn("w-full", className)} {...props} /></li>;
}

export function Retry({ query, className, children }: {
  query: { error: Error | null; refetch: () => unknown };
  className?: string;
  children: React.ReactNode;
}) {
  return query.error && (
    <Button variant="link" size="sm" className={cn("self-start px-0 text-danger", className)} onClick={() => void query.refetch()}>
      {children}
    </Button>
  );
}

export function Modal({ close, className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content> & { close: () => void }) {
  const { root, content } = useExit(close);
  const [container] = useState(() => document.fullscreenElement);
  return (
    <DialogPrimitive.Root {...root}>
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Overlay className="ui-enter fixed inset-0 z-30 bg-black/60 backdrop-blur-sm data-[state=closed]:ui-exit" />
        <DialogPrimitive.Content
          ref={content}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={"fixed top-1/2 left-1/2 z-40 w-[min(94%,450px)] -translate-1/2 rounded-3xl bg-raised text-ink outline-none ui-enter data-[state=closed]:ui-exit " + className}
          {...props}
        >
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const dialogTitles = { statistics: "統計", words: "単語帳", dictionary: "辞書", generated: "自動作成カード", deleted: "削除したカード", editor: "例文カードを作成" };

export function Dialog({ id, busy = false, children, close, ...props }: Omit<React.ComponentProps<typeof Modal>, "id"> & {
  id: keyof typeof dialogTitles;
  busy?: boolean;
}) {
  return (
    <Modal
      close={close}
      id={id}
      aria-describedby={undefined}
      onEscapeKeyDown={(e) => {
        if (busy || document.querySelector('[data-slot="word-popover"]')) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (busy) e.preventDefault();
      }}
      className="[&#dictionary]:w-[min(96%,600px)] [&#dictionary]:max-h-[94dvh] [&#dictionary]:h-[min(calc(60svh+12rem),772px)] [&#editor]:w-[min(94%,540px)] [&#editor]:max-h-[94dvh] [&#statistics]:min-h-[min(32rem,85dvh)] [&#generated]:h-[min(36rem,85dvh)] [&#dictionary]:p-4 flex max-h-[85dvh] flex-col p-5"
      {...props}
    >
      <DialogPrimitive.Close asChild>
        <Button aria-label="閉じる" variant="ghost" size="icon" disabled={busy} className="absolute top-5 right-5 [#dictionary_&]:top-4 [#dictionary_&]:right-4">
          <XIcon size={20} />
        </Button>
      </DialogPrimitive.Close>
      <DialogPrimitive.Title className="mb-4 shrink-0 pr-12 text-xl leading-11 font-semibold">{dialogTitles[id]}</DialogPrimitive.Title>
      {id === "dictionary" ? <div className="min-h-0 flex-1">{children}</div> : (
        <div className="scroll-fade -mx-4 -mb-4 min-h-0 rounded-b-[20px] flex-1 overflow-auto overscroll-contain px-4 pb-4">{children}</div>
      )}
    </Modal>
  );
}

export function WordPopover({
  anchor,
  container,
  close,
  children,
}: {
  anchor: { getBoundingClientRect: () => DOMRect };
  container: HTMLElement;
  close: () => void;
  children: React.ReactNode;
}) {
  const { root, content } = useExit(close);
  return (
    <Popover.Root {...root}>
      <Popover.Anchor virtualRef={{ current: anchor }} />
      <Popover.Portal container={container}>
        <Popover.Content
          ref={content}
          data-slot="word-popover"
          aria-label="単語の読み"
          side={container === document.body ? "top" : "bottom"}
          sideOffset={8}
          collisionPadding={{ top: 60, bottom: 80, left: 12, right: 12 }}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-max max-w-[min(22rem,calc(100vw-2rem))] origin-(--radix-popover-content-transform-origin) flex-col rounded-panel border border-ink/10 bg-raised text-ink shadow-xl outline-none ui-enter motion-safe:zoom-in-95 data-[state=closed]:ui-exit motion-safe:data-[state=closed]:zoom-out-95"
        >
          <div className="scroll-fade min-h-0 overflow-auto px-5 py-4">{children}</div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

export function DropdownMenuContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        sideOffset={4}
        className={cn(
          "z-50 flex max-h-(--radix-dropdown-menu-content-available-height) flex-col min-w-[8rem] overflow-hidden rounded-panel border border-ink/10 bg-raised p-1 text-ink shadow-xl duration-180 ease-out data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none!",
          className,
        )}
        {...props}
      >
        <div className="scroll-fade min-h-0 overflow-x-hidden overflow-y-auto">{children}</div>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Item>) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-inner px-2 py-1.5 text-sm outline-hidden select-none focus:bg-ink/10 focus:text-ink data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-subtle",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return <DropdownMenuPrimitive.Label className={cn("px-2 py-1.5 text-xs text-subtle", className)} {...props} />;
}

export function DropdownMenuRadioItem({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      className={cn(
        "flex cursor-default items-center rounded-inner px-2 py-1.5 text-sm whitespace-nowrap outline-hidden transition-colors select-none focus:bg-ink/10 data-[state=checked]:bg-ink/8 data-[state=checked]:text-oak",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  label,
  value,
  disabled,
  options,
  onValueChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  options: readonly string[];
  onValueChange: (value: string) => void;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        aria-label={label}
        className="flex h-11 shrink-0 items-center justify-between gap-2 rounded-full bg-ink/8 pr-3 pl-4 text-sm whitespace-nowrap outline-none transition-colors hover:bg-ink/15 focus-visible:ring-2 focus-visible:ring-oak/60 disabled:opacity-50 data-[state=open]:bg-ink/15"
      >
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon asChild>
          <CaretDownIcon className="size-4 text-subtle" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          align="start"
          sideOffset={5}
          collisionPadding={10}
          className="z-[60] max-h-(--radix-select-content-available-height) min-w-32 origin-(--radix-select-content-transform-origin) overflow-hidden rounded-panel border border-ink/10 bg-raised text-ink shadow-xl ui-enter motion-safe:zoom-in-95"
        >
          <SelectPrimitive.Viewport className="scroll-fade min-w-(--radix-select-trigger-width) p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option}
                value={option}
                className="relative flex min-h-10 cursor-default items-center rounded-inner pr-9 pl-3 text-sm whitespace-nowrap outline-none select-none focus:bg-ink/10 data-[state=checked]:text-oak"
              >
                <SelectPrimitive.ItemText>{option}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-3 grid size-4 place-items-center">
                  <CheckIcon size={15} weight="bold" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-12 w-full min-w-0 rounded-panel border border-transparent bg-surface px-4 text-base outline-none placeholder:text-subtle focus-visible:border-oak/60 focus-visible:ring-2 focus-visible:ring-oak/20",
        className,
      )}
      {...props}
    />
  );
}

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-track p-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-oak/60 data-[state=checked]:bg-leaf",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="size-6 rounded-full bg-white transition-transform data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  );
}

export function Choices({ label, value, options, className, itemClassName, onChange }: {
  label: string;
  value: string;
  options: readonly (string | { id: string; word: React.ReactNode })[];
  className?: string;
  itemClassName?: string;
  onChange: (value: string) => void;
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      value={value}
      className={cn("flex items-center gap-1.5", className)}
      onValueChange={(next) => {
        if (next) onChange(next);
      }}
    >
      {options.map((option) => {
        const [id, text] = typeof option === "string" ? [option, option] : [option.id, option.word];
        return <ToggleGroupPrimitive.Item key={id} value={id} className={cn(toggle, itemClassName)}>{text}</ToggleGroupPrimitive.Item>;
      })}
    </ToggleGroupPrimitive.Root>
  );
}

export function Toggle({ className, ...props }: React.ComponentProps<typeof TogglePrimitive.Root>) {
  return <TogglePrimitive.Root className={cn(toggle, className)} {...props} />;
}
