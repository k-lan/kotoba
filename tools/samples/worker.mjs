export default {
  async fetch(request, env) {
    const { hostname } = new URL(request.url);
    if (!["localhost", "127.0.0.1"].includes(hostname) || request.headers.has("Origin"))
      return new Response(null, { status: 403 });
    if (request.method !== "POST" || request.headers.get("Content-Type") !== "application/json")
      return new Response(null, { status: 405 });
    const input = await request.json();
    try {
      if (input.text) return new Response(await env.SAMPLES.speak(input.text, input.speaker, input.delivery), { headers: { "Content-Type": "audio/wav" } });
      return Response.json(await env.SAMPLES.write(input.word, input.reading, input.avoid));
    } catch (error) {
      return Response.json({ error: error.message }, { status: 502 });
    }
  },
};
