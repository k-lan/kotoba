import { z } from "zod";

export interface Part {
  text: string;
  speaker: "woman" | "man";
  delivery: string;
}

const voices: Record<Part["speaker"], [string, ...string[]]> = {
  woman: ["Zephyr", "Kore", "Leda", "Aoede", "Callirrhoe", "Autonoe", "Despina", "Erinome", "Laomedeia", "Achernar", "Gacrux", "Pulcherrima", "Vindemiatrix", "Sulafat"],
  man: ["Puck", "Charon", "Fenrir", "Orus", "Enceladus", "Iapetus", "Umbriel", "Algieba", "Algenib", "Rasalgethi", "Alnilam", "Schedar", "Achird", "Zubenelgenubi", "Sadachbia", "Sadaltager"],
};

const reply = z.object({
  candidates: z.array(z.object({
    content: z.object({ parts: z.array(z.object({ inlineData: z.object({ mimeType: z.literal("audio/wav"), data: z.base64().min(1) }) })).min(1) }),
  })).min(1),
});

export async function speak(key: string | undefined, { text, speaker, delivery }: Part, send = fetch) {
  if (!key) throw new Error("Speech is not configured");
  if (typeof text !== "string" || !text.trim() || text.length > 120) throw new Error("Use 1 to 120 characters");
  const cast = voices[speaker];
  const voice = cast[Math.floor(Math.random() * cast.length)] ?? cast[0];
  const style = delivery.slice(0, 200) + ". Standard Tokyo Japanese, natural conversational speed, clear pronunciation.";
  const response = await send("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(60000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text, speech_metadata: { style } }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    }),
  });
  if (!response.ok) throw new Error("Speech request failed (" + response.status + ")");
  const data = reply.parse(await response.json()).candidates[0]?.content.parts[0]?.inlineData.data ?? "";
  return { audio: Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer, voice };
}
