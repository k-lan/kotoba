import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ChartBarIcon } from "@phosphor-icons/react/ChartBar";
import { DotsThreeIcon } from "@phosphor-icons/react/DotsThree";
import { DeviceMobileIcon } from "@phosphor-icons/react/DeviceMobile";
import { SignOutIcon } from "@phosphor-icons/react/SignOut";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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
        <DropdownMenuItem id="promptMode" onSelect={actions.switchPrompt}>
          <SpeakerHighIcon />
          音声付きカード
          <span className="ml-auto text-emerald-200">{actions.wordFirst ? "単語から" : "音声から"}</span>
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
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={actions.logout} className="text-red-300">
          <SignOutIcon />
          ログアウト
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
