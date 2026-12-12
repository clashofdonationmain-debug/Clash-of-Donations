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
        console.log("COD live sync completed:", JSON.stringify({
          checked: result.checked,
          saved: result.saved,
          total: result.total,
          batches: result.batches,
          failed: Array.isArray(result.results) ? result.results.filter(item => item.ok !== true).map(item => ({
            tag:item.tag, error:item.error, http_status:item.http_status
          })) : [],
          completed_at: result.completed_at
        }));
      } catch (error) {
        console.error("COD live sync request failed:", String(error?.message || error));
      }
    })());
  }
};
