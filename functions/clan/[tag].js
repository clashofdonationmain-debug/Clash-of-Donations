const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

export async function onRequest({ params, env, request }) {
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=300, s-maxage=900"
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const rawTag = String(params.tag || "").trim().toUpperCase();
  const tag = rawTag.startsWith("#") ? rawTag : "#" + rawTag;
  if (!/^#[0289PYLQGRJCUV]{5,15}$/.test(tag)) {
    return new Response("Clan not found", { status: 404, headers });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return new Response("Clan profile temporarily unavailable", { status: 503, headers });
  }

  try {
    const supabaseBase = env.SUPABASE_URL.endsWith("/") ? env.SUPABASE_URL.slice(0, -1) : env.SUPABASE_URL;
    const endpoint = new URL(supabaseBase + "/rest/v1/clans");
    endpoint.search = new URLSearchParams({
      select: "tag,name,leader_name,description,badge_url,approved,removed_at,clan_snapshots(donated,received,captured_at)",
      tag: "eq." + tag,
      approved: "eq.true",
      removed_at: "is.null",
      "clan_snapshots.order": "captured_at.desc",
      "clan_snapshots.limit": "1",
      limit: "1"
    }).toString();
    const response = await fetch(endpoint.toString(), {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("Clan lookup failed");
    const rows = await response.json();
    const clan = rows[0];
    if (!clan) return new Response("Clan not found", { status: 404, headers });

    const snapshot = Array.isArray(clan.clan_snapshots) ? clan.clan_snapshots[0] || {} : {};
    const name = clan.name || "Verified Clan";
    const description = clan.description || name + " is an approved clan tracked on Clash of Donations.";
    const canonical = "https://clashofdonations.com/clan/" + encodeURIComponent(rawTag.replace(/^#/, ""));
    const title = name + " (" + tag + ") | Clash of Donations";
    const donated = Number(snapshot.donated || 0).toLocaleString("en-IN");
    const received = Number(snapshot.received || 0).toLocaleString("en-IN");
    const logo = "https://clashofdonations.com/cod-google-logo.svg";
    const schema = {
      "@context": "https://schema.org",
      "@type": "Organization",
      name,
      url: canonical,
      description,
      identifier: tag,
      parentOrganization: {
        "@type": "Organization",
        name: "Clash of Donations",
        url: "https://clashofdonations.com/"
      }
    };
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description.slice(0, 155))}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${esc(canonical)}">
<link rel="icon" href="/cod-google-logo.svg?v=20261226-cod-wordmark-v4" type="image/svg+xml">
<meta property="og:type" content="website"><meta property="og:site_name" content="Clash of Donations">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${logo}">
<meta name="twitter:card" content="summary"><script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#070c15;color:#eaf6ff;font:16px/1.6 system-ui,sans-serif}
main{max-width:850px;margin:38px auto;padding:24px}.brand{display:flex;align-items:center;gap:14px;margin-bottom:28px}.brand img{width:120px;height:42px;object-fit:contain}.panel{border:1px solid #16466a;border-radius:18px;padding:26px;background:linear-gradient(145deg,#101e2d,#09121e);box-shadow:0 12px 40px #0005}
h1{font-size:clamp(26px,5vw,40px);line-height:1.2;margin:0 0 6px}.tag{color:#62caff;font-weight:800}.desc{color:#b5c9d8;margin:18px 0}.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.stat{background:#071522;border:1px solid #173b56;border-radius:12px;padding:16px}.stat small{display:block;color:#89a9bf;font-size:11px;font-weight:800;letter-spacing:.08em}.stat b{display:block;font-size:24px;margin-top:4px}.leader{margin:18px 0;color:#c6d9e8}.back{display:inline-block;margin-top:24px;padding:10px 15px;border-radius:10px;background:#087fc0;color:#fff;text-decoration:none;font-weight:800}
.profile-info{margin-top:24px;padding-top:18px;border-top:1px solid #173b56;color:#b5c9d8}.profile-info h2{font-size:19px;color:#eaf6ff}.profile-info p{margin:10px 0}.profile-info .back{margin-right:10px}footer{color:#7896ab;font-size:12px;margin-top:22px}@media(max-width:520px){main{padding:16px;margin:18px auto}.panel{padding:20px}.stat b{font-size:20px}}
</style></head><body><main>
<a class="brand" href="/" aria-label="Clash of Donations home"><img src="/cod-logo.svg" alt="COD — Clash of Donations"></a>
<article class="panel"><h1>${esc(name)}</h1><div class="tag">${esc(tag)}</div>
<p class="desc">${esc(description)}</p>
<p class="leader"><strong>Clan Leader:</strong> ${esc(clan.leader_name || "Not available")}</p>
<div class="stats"><div class="stat"><small>TOTAL DONATED</small><b>${donated}</b></div><div class="stat"><small>TOTAL RECEIVED</small><b>${received}</b></div></div>
<section class="profile-info"><h2>About this clan profile</h2><p>This page belongs to an approved clan listed on the Clash of Donations leaderboard. The clan tag is its unique in-game identifier, helping visitors distinguish it from clans with similar names.</p><p>The donation figures above come from the latest stored tracking snapshot available to Clash of Donations. Total Donated represents troops donated by clan members; Total Received represents troops received by members. These figures describe the captured snapshot and may change as new official game data is synchronized.</p><p>Clan descriptions and leader details are shown as supplied in the approved clan record. Clash of Donations is an independent community leaderboard and is not affiliated with Supercell.</p><a class="back" href="/clans">Browse all verified clans</a> · <a class="back" href="/">← Back to Clan Leaderboard</a></section></article>
<footer>Verified clan profile · Clash of Donations · Latest stored official tracking snapshot</footer>
</main></body></html>`;
    return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
  } catch {
    return new Response("Clan profile temporarily unavailable", { status: 503, headers });
  }
}
