// COD API Worker: serves health checks and runs the trusted live-data collector.
const SYNC_URL = "https://clash-of-donations.pages.dev/api/sync-clans";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "cod-api", scheduler: "1-minute" });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      if (!env.COD_SYNC_SECRET) {
        console.error("COD live sync skipped: COD_SYNC_SECRET is not configured on this Worker.");
        return;
      }
      try {
        // One parent request loads approved clans and season settings once.
        // The Pages Function then fans out internal batches with that shared context.
        const response = await fetch(SYNC_URL, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.COD_SYNC_SECRET,
            Accept: "application/json"
          }
        });
        const body = await response.text();
        let result = null;
        try { result = JSON.parse(body); } catch {}
        if (!response.ok || !result || !Number.isInteger(result.total)) {
          console.error("COD live sync request failed:", JSON.stringify({
            http_status: response.status,
            error: result?.error || body.slice(0,300)
          }));
          return;
        }
        // Log only slow or retried syncs. This adds no Supabase reads, writes, or log scans.
        const diagnostic = result.diagnostics || {};
        if ((Number(result.duration_ms) || 0) >= 45000 || (Number(diagnostic.api_retries) || 0) > 0) {
          console.warn("COD live sync latency:", JSON.stringify({
            duration_ms: Number(result.duration_ms) || null,
            checked: Number(result.checked) || 0,
            total: Number(result.total) || 0,
            api_requests: Number(diagnostic.api_requests) || 0,
            api_retries: Number(diagnostic.api_retries) || 0,
            api_elapsed_ms: Number(diagnostic.api_elapsed_ms) || 0,
            api_statuses: diagnostic.api_statuses || {}
          }));
        }
      } catch (error) {
        console.error("COD live sync request failed:", String(error?.message || error));
      }
    })());
  }
};
