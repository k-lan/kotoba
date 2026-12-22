export interface VoiceConfig {
  AZURE_SPEECH_REGION?: string;
  AZURE_SPEECH_KEY?: string;
}

const entities = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&apos;"]]);

export async function speak(config: VoiceConfig, text: string, voice: string, send = fetch) {
  const { AZURE_SPEECH_REGION: region, AZURE_SPEECH_KEY: key } = config;
  if (!key || !region || !/^[a-z0-9]{2,40}$/.test(region)) throw new Error("Speech is not configured");
  if (typeof text !== "string" || !text.trim() || text.length > 120) throw new Error("Use 1 to 120 characters");
  if (typeof voice !== "string" || !/^ja-JP-[A-Za-z]+Neural$/.test(voice)) throw new Error("Use a standard Japanese voice");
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
  return response.arrayBuffer();
}
