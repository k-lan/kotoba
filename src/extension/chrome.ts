import { startYoutube } from "./youtube.tsx";

const { toggle } = startYoutube(message => chrome.runtime.sendMessage(message));
chrome.runtime.onMessage.addListener(message => {
  if (message === "toggle") toggle();
});
