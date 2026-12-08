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
        const totals = { checked:0, saved:0, batches:0, failed:[] };
        const batchSize = 2;
        // Each Pages Function invocation handles only two clans, staying
        // well below the Free-plan external-subrequest cap. Continue through
        // all batches even when an individual clan returns an API error.
        for (let batch=0; batch<50; batch++) {
          const response = await fetch(SYNC_URL + "?batch=" + batch, {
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
            console.error("COD live sync batch request failed:", JSON.stringify({
              batch, http_status:response.status, error:result?.error || body.slice(0,300)
            }));
            return;
          }
          totals.checked += Number(result.checked) || 0;
          totals.saved += Number(result.saved) || 0;
          totals.batches++;
          if (Array.isArray(result.results)) {
            totals.failed.push(...result.results.filter(item => item.ok !== true).map(item => ({
              tag:item.tag, error:item.error, http_status:item.http_status
            })));
          }
          if (!result.has_more) {
            console.log("COD live sync batches completed:", JSON.stringify({
              ...totals, total:result.total, completed_at:result.completed_at
            }));
            return;
          }
        }
        console.error("COD live sync stopped: safety batch limit reached.", JSON.stringify(totals));
      } catch (error) {
        console.error("COD live sync request failed:", String(error?.message || error));
      }
    })());
  }
};
