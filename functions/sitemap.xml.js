const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://clashofdonations.com/</loc>
  </url>
  <url>
    <loc>https://clashofdonations.com/about</loc>
  </url>
  <url>
    <loc>https://clashofdonations.com/clash-of-clans-donation-leaderboard</loc>
  </url>
</urlset>`;

export function onRequest({ request }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Cache-Control": "public, max-age=3600" }
    });
  }

  return new Response(request.method === "HEAD" ? null : SITEMAP, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
