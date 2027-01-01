import { BookOpenIcon } from "@phosphor-icons/react/BookOpen";
import { ListBulletsIcon } from "@phosphor-icons/react/ListBullets";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { ChartBarIcon } from "@phosphor-icons/react/ChartBar";
import { EqualsIcon } from "@phosphor-icons/react/Equals";
import { DeviceMobileIcon } from "@phosphor-icons/react/DeviceMobile";
import { SignOutIcon } from "@phosphor-icons/react/SignOut";
import { SparkleIcon } from "@phosphor-icons/react/Sparkle";
import { SpeakerHighIcon } from "@phosphor-icons/react/SpeakerHigh";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { useRef, useState } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  smoothly,
} from "../../ui.tsx";

interface Actions {
  wordFirst: boolean;
  switchPrompt: () => void;
  stats: () => void;
  generated: () => void;
  deleted: () => void;
  refresh: () => void;
  logout: () => void;
  requestShake: (() => Promise<boolean>) | undefined;
  enabled: boolean | null;
  toggle: (value: boolean | null) => void;
}

interface ReviewTools {
  edit: { begin: () => void; discard: () => void; disabled: boolean } | undefined;
  dictionary: () => void;
  words: () => void;
}

export function Menu({ actions, review }: { actions: Actions; review?: ReviewTools }) {
  const editAfterClose = useRef(false);
  const { enabled: shake, toggle: setShake, requestShake } = actions;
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
        <Button id="menu" size="icon" aria-label="メニュー"
          {...(review && { variant: "ghost", className: "text-oak hover:text-oak data-[state=open]:bg-ink/10" })}>
          <EqualsIcon size={20} weight={review ? "regular" : "bold"} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={12}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (editAfterClose.current) {
            editAfterClose.current = false;
            review?.edit?.begin();
          }
        }}
        className="w-60 p-1.5 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3"
      >
        {review && (
          <>
            {review.edit && (
              <>
                <DropdownMenuItem id="edit" onSelect={() => { editAfterClose.current = true; }} disabled={review.edit.disabled}>
                  <PencilSimpleIcon />
                  カードを編集
                </DropdownMenuItem>
                <DropdownMenuItem id="deleteCard" onSelect={review.edit.discard} disabled={review.edit.disabled}>
                  <TrashIcon />
                  カードを削除
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem id="openDictionary" onSelect={review.dictionary}>
              <BookOpenIcon />
              辞書
            </DropdownMenuItem>
            <DropdownMenuItem id="vocab" onSelect={review.words}>
              <ListBulletsIcon />
              単語帳
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem id="statsButton" onSelect={actions.stats}>
          <ChartBarIcon />
          統計
        </DropdownMenuItem>
        <DropdownMenuItem id="generatedButton" onSelect={actions.generated}>
          <SparkleIcon />
          自動作成カード
        </DropdownMenuItem>
        <DropdownMenuItem id="deletedButton" onSelect={actions.deleted}>
          <TrashIcon />
          削除したカード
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
        {requestShake && (
          <DropdownMenuItem
            id="shake"
            disabled={shake === null}
            onSelect={async (event) => {
              event.preventDefault();
              if (shake) setShake(false);
              else setShake(await requestShake() ? true : null);
            }}
          >
            <DeviceMobileIcon />
            {shake === null ? "センサーを利用できません" : "振って取り消す"}
            <span className="ml-auto text-subtle">{shake === null ? "" : shake ? "オン" : "オフ"}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuLabel className="pt-3">外観</DropdownMenuLabel>
        <DropdownMenuRadioGroup id="theme" value={theme} onValueChange={(next) => smoothly(() => choose(next))} className="flex gap-1 px-1 pb-2">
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
