export interface VoiceConfig {
  AZURE_SPEECH_REGION?: string | undefined;
  AZURE_SPEECH_KEY?: string | undefined;
}

const entities = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&apos;"]]);

const voices: [string, ...string[]] = ["ja-JP-KeitaNeural", "ja-JP-DaichiNeural", "ja-JP-NaokiNeural"];

export async function speak(config: VoiceConfig, text: string, send = fetch) {
  const { AZURE_SPEECH_REGION: region, AZURE_SPEECH_KEY: key } = config;
  if (!key || !region || !/^[a-z0-9]{2,40}$/.test(region)) throw new Error("Speech is not configured");
  if (typeof text !== "string" || !text.trim() || text.length > 120) throw new Error("Use 1 to 120 characters");
  const voice = voices[Math.floor(Math.random() * voices.length)] ?? voices[0];
  const spoken = text.replace(/[&<>"']/g, c => entities.get(c) ?? "");
  const response = await send("https://" + region + ".tts.speech.microsoft.com/cognitiveservices/v1", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/ssml+xml",
      "Ocp-Apim-Subscription-Key": key,
      "User-Agent": "speech-client",
      "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
    },
    body: '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ja-JP"><voice name="' + voice + '">' + spoken + "</voice></speak>",
  });
  if (!response.ok) throw new Error("Speech request failed (" + response.status + ")");
  return { audio: await response.arrayBuffer(), voice };
}
