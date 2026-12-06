// Cloudflare Worker starter. Configure secrets with `wrangler secret put`.
// Never put the Supercell API token in public website JavaScript.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true, service: "cod-api" });
    if (url.pathname === "/clans" && request.method === "GET") {
      if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        return Response.json({ clans: [], configured: false }, { status: 503 });
      }
      // TODO: query approved clan snapshots from Supabase using server-side credentials.
      return Response.json({ clans: [], configured: false, message: "Database query not configured yet." });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },
  async scheduled(event, env, ctx) {
    // TODO: poll only approved clan tags at a safe interval, respecting official API limits.
    // Do not attempt a 10-second scheduled poll: Cloudflare Cron Triggers have minute-level schedules.
  }
};
