// Cloudflare Worker: serves the app (static assets) and the coach API.
// Static files never reach this code (see run_worker_first in wrangler.jsonc).

import { coachStatus, explain } from "./coach.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/coach/status") return coachStatus(env);
    if (pathname === "/api/coach/explain") return explain(request, env);
    if (pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
