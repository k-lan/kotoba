import type { ReactNode } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { Link } from "@tanstack/react-router";
import { NavigationMenu } from "radix-ui";

const destinations = [
  { to: "/", label: "今日", id: "today" },
  { to: "/mine", label: "採集", id: "mine" },
  { to: "/words", label: "単語帳", id: "language" },
];
const destinationStyle =
  "flex min-h-10 items-center rounded-full px-3 text-[15px] whitespace-nowrap text-subtle transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-oak aria-[current=page]:font-semibold aria-[current=page]:text-ink";

export function Destinations({ current, go }: { current: string; go: (to: string) => void }) {
  return (
    <div className="-ml-3 flex h-11 items-center gap-1">
      {destinations.map(({ to, label }) => (
        <button key={to} type="button" className={destinationStyle} aria-current={to === current ? "page" : undefined} onClick={() => go(to)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Navigation({
  text,
  mining,
  placeholder,
  search,
  leave,
  children,
}: {
  text: string;
  mining: boolean;
  placeholder: string;
  search: (text: string) => void;
  leave: () => void;
  children: ReactNode;
}) {
  return (
    <header
      id="navigation"
      className="grid w-full shrink-0 grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3 select-none sm:grid-cols-[minmax(max-content,1fr)_minmax(0,32.5rem)_1fr] sm:px-6"
    >
      <NavigationMenu.Root aria-label="メイン" className="min-w-0">
        <NavigationMenu.List data-slot="navigation-menu-list" className="flex items-center gap-1 sm:-ml-3">
          {destinations.filter(({ to }) => mining || to !== "/mine").map(({ to, label, id }) => (
            <NavigationMenu.Item key={to}>
              <NavigationMenu.Link asChild>
                <Link
                  to={to}
                  id={id}
                  onClick={leave}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={destinationStyle}
                >
                  {label}
                </Link>
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          ))}
        </NavigationMenu.List>
      </NavigationMenu.Root>
      <form
        role="search"
        className="flex h-11 min-w-0 items-center gap-2.5 rounded-full bg-surface px-4 text-subtle -outline-offset-[1.5px] outline-oak focus-within:outline-[1.5px] max-sm:order-last max-sm:col-span-2"
        onSubmit={(event) => event.preventDefault()}
      >
        <MagnifyingGlassIcon aria-hidden size={17} className="shrink-0" />
        <input
          id="omnibox"
          type="search"
          autoComplete="off"
          aria-label="検索"
          placeholder={placeholder}
          maxLength={1000}
          value={text}
          onChange={(event) => search(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
        />
      </form>
      <div className="flex justify-end max-sm:col-start-2 max-sm:row-start-1">{children}</div>
    </header>
  );
}
