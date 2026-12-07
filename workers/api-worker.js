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
        const response = await fetch(SYNC_URL, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.COD_SYNC_SECRET,
            Accept: "application/json"
          }
        });
        const body = await response.text();
        if (!response.ok) {
          console.error("COD live sync failed:", response.status, body.slice(0, 500));
          return;
        }
        console.log("COD live sync completed:", body.slice(0, 1000));
      } catch (error) {
        console.error("COD live sync request failed:", String(error?.message || error));
      }
    })());
  }
};
