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
  const url = base + "/clans?select=tag,name,leader_name,description,category,badge_url,approved,removed_at,tracking_started_at,clan_snapshots(donated,received,captured_at)&order=name.asc";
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
    const activeRows = rows.filter(row => row.approved === true); 
    const banned = rows.filter(row => row.removed_at && row.approved !== true).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));
    const clans = activeRows.map(row => {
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
        tracking_started_at: row.tracking_started_at || null,
        donated: Number(latest.donated || 0),
        received: Number(latest.received || 0),
        daily_donated: null,
        daily_received: null,
        captured_at: latest.captured_at || null
      };
    });

    // Daily totals use each clan's own tracking start, not a global 10:30 reset.
    // The active 24-hour window is anchored to tracking_started_at.
    if (clans.length) {
      const now = new Date();
      const active = clans.filter(c => c.tracking_started_at && Number.isFinite(new Date(c.tracking_started_at).getTime()));
      const totals = await Promise.all(active.map(async clan => {
        const trackingStart = new Date(clan.tracking_started_at);
        const ist = new Date(now.getTime() + 330 * 60000);
        const y = ist.getUTCFullYear(), m = ist.getUTCMonth(), d = ist.getUTCDate();
        let windowStart = new Date(Date.UTC(y, m, d, 10, 30) - 330 * 60000);
        if (now < windowStart) windowStart = new Date(windowStart.getTime() - 86400000);
        const firstWindow = trackingStart.getTime() > windowStart.getTime();
        const baselineAt = firstWindow ? trackingStart : windowStart;
        const recentStart = new Date(now.getTime() - 10 * 60000);
        const baselineStart = new Date(windowStart.getTime() - 15 * 60000);
        const filter = "eq." + encodeURIComponent(clan.tag);
        const common = "/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=" + filter;
        const auth = {
          "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
          "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          "Accept": "application/json"
        };
        const [currentRes, baselineRes] = await Promise.all([
          fetch(base + common + "&captured_at=gte." + encodeURIComponent(recentStart.toISOString()) +
            "&order=captured_at.desc&limit=10000", { headers: auth }),
          fetch(base + common + (firstWindow
            ? "&captured_at=gte." + encodeURIComponent(baselineAt.toISOString()) + "&order=captured_at.asc&limit=10000"
            : "&captured_at=lte." + encodeURIComponent(windowStart.toISOString()) + "&order=captured_at.desc&limit=10000"), { headers: auth })
        ]);
        if (!currentRes.ok || !baselineRes.ok) return { tag: clan.tag, complete: false };
        const [currentRows, baselineRows] = await Promise.all([currentRes.json(), baselineRes.json()]);
        const latest = new Map(), baseline = new Map();
        for (const r of currentRows) {
          const key = String(r.player_tag || "").toUpperCase(), t = new Date(r.captured_at).getTime();
          if (!key || !Number.isFinite(t) || t > now.getTime() + 60000 || now.getTime() - t > 10 * 60000) continue;
          if (!latest.has(key)) latest.set(key, r);
        }
        for (const r of baselineRows) {
          const key = String(r.player_tag || "").toUpperCase(), t = new Date(r.captured_at).getTime();
          if (!key || !Number.isFinite(t)) continue;
          if (!baseline.has(key)) baseline.set(key, r);
        }
        let donated = 0, received = 0, complete = latest.size > 0;
        for (const [key, current] of latest) {
          const before = baseline.get(key);
          if (!before) { complete = false; break; }
          const beforeAt = new Date(before.captured_at).getTime();
          const currentAt = new Date(current.captured_at).getTime();
          const d = Number(current.donations), bd = Number(before.donations);
          const r = Number(current.donations_received), br = Number(before.donations_received);
          if (!Number.isFinite(beforeAt) || (firstWindow
              ? beforeAt < baselineAt.getTime()
              : beforeAt > windowStart.getTime() || windowStart.getTime() - beforeAt > 15 * 60000) ||
              beforeAt >= currentAt ||
              !Number.isFinite(d) || !Number.isFinite(bd) || d < bd ||
              !Number.isFinite(r) || !Number.isFinite(br) || r < br) { complete = false; break; }
          donated += d - bd;
          received += r - br;
        }
        return { tag: clan.tag, donated, received, complete };
      }));
      for (const total of totals) {
        const clan = clans.find(c => c.tag === total.tag);
        if (clan && total.complete) {
          clan.daily_donated = total.donated;
          clan.daily_received = total.received;
        }
      }
    }
    return Response.json({ clans, banned, configured: true }, { headers });
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
