import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ChartBarIcon } from "@phosphor-icons/react/ChartBar";
import { EqualsIcon } from "@phosphor-icons/react/Equals";
import { DeviceMobileIcon } from "@phosphor-icons/react/DeviceMobile";
import { SignOutIcon } from "@phosphor-icons/react/SignOut";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import { useState } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../ui.tsx";

interface Actions {
  wordFirst: boolean;
  switchPrompt: () => void;
  stats: () => void;
  refresh: () => void;
  logout: () => void;
  shake: ((enable: boolean) => Promise<boolean>) | undefined;
  enabled: boolean | null;
  toggle: (value: boolean | null) => void;
}

export function Menu({ actions }: { actions: Actions }) {
  const { enabled: shake, toggle: setShake } = actions;
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? "system");
  function choose(next: string) {
    setTheme(next);
    if (next === "light" || next === "dark") {
      localStorage.setItem("theme", next);
      document.documentElement.setAttribute("data-theme", next);
    } else {
      localStorage.removeItem("theme");
      document.documentElement.removeAttribute("data-theme");
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id="menu" size="icon" aria-label="メニュー">
          <EqualsIcon size={20} weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={12}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="w-60 p-1.5 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3"
      >
        <DropdownMenuItem id="statsButton" onSelect={actions.stats}>
          <ChartBarIcon />
          統計
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.refresh}>
          <ArrowClockwiseIcon />
          復習リストを更新
        </DropdownMenuItem>
        <DropdownMenuItem id="promptMode" onSelect={actions.switchPrompt}>
          <SpeakerHighIcon />
          音声付きカード
          <span className="ml-auto text-subtle">{actions.wordFirst ? "単語から" : "音声から"}</span>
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
            <span className="ml-auto text-subtle">{shake === null ? "" : shake ? "オン" : "オフ"}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuLabel className="pt-3">外観</DropdownMenuLabel>
        <DropdownMenuRadioGroup id="theme" value={theme} onValueChange={choose} className="flex gap-1 px-1 pb-2">
          {[
            ["system", "システム"],
            ["light", "ライト"],
            ["dark", "ダーク"],
          ].map(([value, label]) => (
            <DropdownMenuRadioItem
              key={value}
              value={value ?? ""}
              onSelect={(event) => event.preventDefault()}
              className="min-h-9 flex-1 justify-center rounded-full"
            >
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuItem onSelect={actions.logout} className="text-danger">
          <SignOutIcon />
          ログアウト
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
