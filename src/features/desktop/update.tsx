import { useSyncExternalStore } from "react";
import { Button } from "../../ui.tsx";

const labels = { available: "アップデート", preparing: "準備中…", ready: "再起動して更新", failed: "再試行" };
const titles = {
  available: "新しいバージョンを準備します。準備中もアプリを使えます",
  preparing: "数分かかることがあります",
  ready: "アプリを閉じて新しいバージョンで開き直します",
  failed: "アップデートできませんでした",
};
const updates = window.kotoba?.updates;
let state: "none" | keyof typeof labels = "none";

function subscribe(changed: () => void) {
  return updates?.listen(next => {
    state = next;
    changed();
  }) ?? (() => undefined);
}

export function UpdateButton() {
  const current = useSyncExternalStore(subscribe, () => state);
  if (!updates || current === "none") return null;
  return <Button id="update" size="sm" className="mr-2 whitespace-nowrap" title={titles[current]} disabled={current === "preparing"}
    onClick={() => current === "ready" ? updates.restart() : updates.prepare()}>{labels[current]}</Button>;
}
