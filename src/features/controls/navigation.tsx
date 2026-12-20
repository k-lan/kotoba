import type { ReactNode } from "react";
import { BookOpenIcon } from "@phosphor-icons/react/BookOpen";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { StackIcon } from "@phosphor-icons/react/Stack";
import { Link } from "@tanstack/react-router";
import { NavigationMenu } from "radix-ui";

const destinations = [
  { to: "/", label: "復習", icon: StackIcon, id: "today" },
  { to: "/mine", label: "例文採集", icon: FilmStripIcon, id: "mine" },
  { to: "/words", label: "ことば", icon: BookOpenIcon, id: "language" },
];

export function Navigation({ children }: { children: ReactNode }) {
  return (
    <header
      id="navigation"
      className="relative flex w-full sm:[&>#menu]:absolute sm:[&>#menu]:right-6 shrink-0 items-center justify-center pt-[env(safe-area-inset-top)] select-none max-sm:justify-between max-sm:gap-1 max-sm:px-3"
    >
      <NavigationMenu.Root aria-label="メイン" className="min-w-0 py-2 max-sm:flex-1">
        <NavigationMenu.List
          data-slot="navigation-menu-list"
          className="flex items-center gap-1 rounded-full bg-surface p-1"
        >
          {destinations.map(({ to, label, icon: Icon, id }) => (
            <NavigationMenu.Item key={to} className="max-sm:flex-1">
              <NavigationMenu.Link asChild>
                <Link
                  to={to}
                  id={id}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-full px-1 text-sm font-semibold whitespace-nowrap text-subtle transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-mint aria-[current=page]:bg-selected aria-[current=page]:text-mint min-[400px]:px-3 sm:px-6 sm:text-[15px]"
                >
                  <Icon aria-hidden className="size-[18px] max-[399px]:hidden" />
                  {label}
                </Link>
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          ))}
        </NavigationMenu.List>
      </NavigationMenu.Root>
      {children}
    </header>
  );
}
