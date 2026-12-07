// Cloudflare Pages Function: read approved COD clans and their latest stored snapshot.
// Supabase service-role credentials remain server-side in Cloudflare Pages secrets.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
  if (request.method !== "GET") {
    return Response.json({ clans: [], configured: false, error: "Method not allowed" }, { status: 405, headers });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ clans: [], configured: false, message: "Supabase secrets are not configured." }, { headers });
  }
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
  const url = base + "/clans?select=tag,name,leader_name,description,category,badge_url,approved,removed_at,clan_snapshots(donated,received,captured_at)&order=name.asc";
  try {
    const upstream = await fetch(url, {
      headers: {
        "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "Accept": "application/json"
      }
    });
    if (!upstream.ok) {
      return Response.json({ clans: [], configured: true, error: "Supabase query failed." }, { status: 502, headers });
    }
    const rows = await upstream.json();
    const activeRows = rows.filter(row => row.approved === true);\n    const banned = rows.filter(row => row.removed_at && row.approved !== true).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));\n    const clans = activeRows.map(row => {
      const snapshots = Array.isArray(row.clan_snapshots) ? row.clan_snapshots : [];
      snapshots.sort((a,b) => String(b.captured_at).localeCompare(String(a.captured_at)));
      const latest = snapshots[0] || {};
      return {
        tag: row.tag,
        badge_url: row.badge_url || null,
        name: row.name,
        leader: row.leader_name || "—",
        description: row.description || "",
        category: row.category || "ac",
        donated: Number(latest.donated || 0),
        received: Number(latest.received || 0),
        captured_at: latest.captured_at || null
      };
    });
    return Response.json({ clans, banned, configured: true }, { headers });
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
