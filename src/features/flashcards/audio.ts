export type Card = {
  ja: string;
  detail?: string;
  target: string;
  definition: string;
  image: string;
  audio: string;
};

const empty = { audio: "", image: "" };

export const samples: readonly [Card, ...Card[]] = [
  {
    ...empty,
    ja: "細かいことはいいから、ざっくり説明してくれる？",
    target: "ざっくり",
    definition: "細かい点を省いて、大まかに。",
  },
  {
    ...empty,
    ja: "てっきりもう帰ったと思ってた。",
    target: "てっきり",
    definition: "疑わずにそうだと思い込む様子。",
  },
  {
    ...empty,
    ja: "今それ言おうと思ってた！",
    target: "〜ようと思ってた",
    definition: "",
  },
];

export function play(
  player: HTMLAudioElement,
  card: Card,
  files: ReadonlyMap<string, File>,
  report: (message: string) => void,
) {
  const file = files.get(card.audio);
  if (file) {
    const url = URL.createObjectURL(file);
    player.src = url;
    let active = true;
    const stop = () => {
      if (!active) return;
      active = false;
      player.onended = null;
      player.pause();
      player.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    player.onended = stop;
    player.play().catch((error: unknown) => {
      if (!active) return;
      report(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Tap play to start audio."
        : "Could not play this file.");
      stop();
    });
    return stop;
  }
  const voice = window.speechSynthesis
    ?.getVoices()
    .find((v) => v.localService && /^ja[-_]/i.test(v.lang));
  if (!voice) {
    report(
      "No local Japanese voice found. Load audio files or reveal the text.",
    );
    return () => {};
  }
  const speech = new SpeechSynthesisUtterance(card.ja);
  speech.voice = voice;
  speech.lang = "ja-JP";
  speech.onerror = (e) => {
    if (e.error !== "interrupted" && e.error !== "canceled")
      report("Voice unavailable.");
  };
  speechSynthesis.speak(speech);
  return () => speechSynthesis.cancel();
}
