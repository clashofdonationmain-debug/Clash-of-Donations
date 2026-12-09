// Serve original Supercell clan badges through COD's own origin.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=3600, s-maxage=86400", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return new Response("Badge service unavailable", { status: 503, headers });
  const tag = (new URL(request.url).searchParams.get("tag") || "").trim().toUpperCase();
  if (!/^#[0-9A-Z]{5,12}$/.test(tag)) return new Response("Invalid clan tag", { status: 400, headers });
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
  try {
    const db = await fetch(base + "/clans?select=badge_url&tag=eq." + encodeURIComponent(tag) + "&limit=1", {
      headers: { "apikey": env.SUPABASE_SERVICE_ROLE_KEY, "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "Accept": "application/json" }
    });
    if (!db.ok) return new Response("Badge lookup failed", { status: 502, headers });
    const rows = await db.json();
    const badgeUrl = rows[0]?.badge_url;
    if (!badgeUrl) return new Response("Original clan badge unavailable", { status: 404, headers });
    const parsed = new URL(badgeUrl);
    if (parsed.protocol !== "https:" || parsed.hostname !== "api-assets.clashofclans.com" || !/^\/badges\/(70|200|512)\/[A-Za-z0-9_-]+\.png$/.test(parsed.pathname)) return new Response("Invalid badge source", { status: 502, headers });
    const image = await fetch(parsed.toString(), { headers: { "Accept": "image/png,image/*;q=0.9,*/*;q=0.1" }, redirect: "follow" });
    if (!image.ok) return new Response("Original clan badge source unavailable", { status: 502, headers });
    const type = image.headers.get("content-type") || "";
    if (!type.startsWith("image/")) return new Response("Invalid badge response", { status: 502, headers });
    return new Response(image.body, { status: 200, headers: { ...headers, "Content-Type": type, "Cache-Control": "public, max-age=86400, s-maxage=604800" } });
  } catch {
    return new Response("Could not load original clan badge", { status: 502, headers });
  }
}
