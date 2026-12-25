const STATIC_URLS = [
  "https://clashofdonations.com/",
  "https://clashofdonations.com/about",
  "https://clashofdonations.com/clans",
  "https://clashofdonations.com/clash-of-clans-donation-leaderboard"
];

export async function onRequest({ request, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Cache-Control": "public, max-age=3600" }
    });
  }

  const urls = [...STATIC_URLS];
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const endpoint = new URL(env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/clans");
      endpoint.search = new URLSearchParams({
        select: "tag",
        approved: "eq.true",
        removed_at: "is.null",
        order: "name.asc",
        limit: "1000"
      }).toString();
      const response = await fetch(endpoint.toString(), {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(8000)
      });
      if (response.ok) {
        const clans = await response.json();
        for (const clan of clans) {
          const tag = String(clan.tag || "").replace(/^#/, "").trim().toUpperCase();
          if (/^[0289PYLQGRJCUV]{5,15}$/.test(tag)) {
            urls.push("https://clashofdonations.com/clan/" + encodeURIComponent(tag));
          }
        }
      }
    } catch {
      // Keep the static sitemap available if Supabase is temporarily unreachable.
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...new Set(urls)].map(url => "  <url><loc>" + url.replace(/&/g, "&amp;") + "</loc></url>").join("\n")}
</urlset>`;

  return new Response(request.method === "HEAD" ? null : xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=900",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
