import { useRef, useState } from "react";
import { Button } from "./primitives.tsx";

export function Login({ desktop }: { desktop: Pick<Desktop, "login" | "onLogin"> }) {
  const [message, status] = useState("");
  const latest = useRef(0);
  async function login(dialog: HTMLDialogElement) {
    const attempt = ++latest.current;
    status("ブラウザでパスキーを確認してください。");
    const signedIn = await desktop.login();
    if (attempt !== latest.current) return;
    if (signedIn) {
      dialog.close();
      status("");
    } else {
      status("ログインできませんでした。もう一度お試しください。");
    }
  }
  return (
    <dialog
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-neutral-950 text-center text-white open:grid open:place-content-center"
      onCancel={e => e.preventDefault()}
      ref={dialog => {
        if (!dialog) return;
        const show = () => {
          if (!dialog.open) dialog.showModal();
          for (const player of document.querySelectorAll("video,audio")) {
            if (player instanceof HTMLMediaElement) player.pause();
          }
        };
        return desktop.onLogin(show);
      }}
    >
      <div className="fixed inset-x-0 top-0 h-14 [-webkit-app-region:drag]" />
      <p role="status" className="mb-6 text-neutral-300">{message || "fluffest.com のパスキーでログインしてください。"}</p>
      <Button variant="default" size="lg" className="mx-auto" onClick={e => {
        const dialog = e.currentTarget.closest("dialog");
        if (dialog) void login(dialog);
      }}>{message ? "もう一度ブラウザを開く" : "ブラウザでログイン"}</Button>
    </dialog>
  );
}
