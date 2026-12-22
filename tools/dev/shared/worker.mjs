import { serve } from "../../../worker/index.ts";

export default {
  fetch(request, env) {
    const { hostname } = new URL(request.url);
    return serve(request, env, () => hostname === "127.0.0.1" ? undefined : new Response(null, { status: 403 }));
  },
};
