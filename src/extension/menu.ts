type Menu = "compact" | "open" | "hidden";
export type Panel = { menu: Menu; transcript: boolean };
export type Command = "toggle" | "minimize" | "hide" | "transcript";

export function changePanel(panel: Panel, command: Command): Panel {
  switch (command) {
    case "toggle":
      return { menu: panel.menu === "open" ? "compact" : "open", transcript: false };
    case "minimize":
      return { menu: "compact", transcript: false };
    case "hide":
      return { menu: "hidden", transcript: false };
    case "transcript":
      return { ...panel, transcript: !panel.transcript };
  }
}
