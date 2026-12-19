import { respond, type Request, type Reply } from "./bridge.ts";

declare const KOTOBA: string;

async function forward(request: Request): Promise<Reply> {
  const tabs = await chrome.tabs.query({ url: KOTOBA + "/*" });
  const tab = tabs.find(t => t.id && !t.discarded && t.url && new URL(t.url).origin === KOTOBA);
  if (!tab?.id) return { error: "別のタブで " + KOTOBA + " を開いてください。" };
  return chrome.tabs.sendMessage(tab.id, request, { frameId: 0 })
    .catch(() => ({ error: "Kotobaのタブを再読み込みしてください。" }));
}

chrome.runtime.onMessage.addListener((request: Request, sender, reply) => {
  if (sender.origin !== "https://www.youtube.com" || sender.frameId !== 0) return false;
  return respond(forward(request), reply);
});

chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, "toggle");
  } catch {
    await chrome.tabs.create({ url: KOTOBA + "/mine" });
  }
});
