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
    const rosterRes = await fetch(base + "/cod_current_members?select=clan_tag,donations,donations_received", {
      headers: {
        "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "Accept": "application/json"
      }
    });
    // Keep the public leaderboard available while the first active-roster sync
    // is pending or if the roster table is temporarily unavailable. Once roster
    // rows exist, they become the source of truth for minus-donation totals.
    const rosterRows = rosterRes.ok ? await rosterRes.json() : [];
    const hasActiveRoster = Array.isArray(rosterRows) && rosterRows.length > 0;
    const activeTotals = new Map();
    for (const member of rosterRows) {
      const current = activeTotals.get(member.clan_tag) || { donated: 0, received: 0, members: 0 };
      current.donated += Number(member.donations) || 0;
      current.received += Number(member.donations_received) || 0;
      current.members += 1;
      activeTotals.set(member.clan_tag, current);
    }
    const activeRows = rows.filter(row => row.approved === true); 
    const banned = rows.filter(row => row.removed_at && row.approved !== true).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));
    const clans = activeRows.map(row => {
      const snapshots = Array.isArray(row.clan_snapshots) ? row.clan_snapshots : [];
      snapshots.sort((a,b) => String(b.captured_at).localeCompare(String(a.captured_at)));
      const latest = snapshots[0] || {};
      const roster = activeTotals.get(row.tag);
      return {
        tag: row.tag,
        badge_url: row.badge_url || null,
        name: row.name,
        leader: row.leader_name || "—",
        description: row.description || "",
        category: row.category || "ac",
        tracking_started_at: row.tracking_started_at || null,
        // Current totals are summed only from the approved clan's active roster.
        // Departed members are removed from cod_current_members by the sync process.
        donated: hasActiveRoster ? (roster ? roster.donated : 0) : Number(latest.donated || 0),
        received: hasActiveRoster ? (roster ? roster.received : 0) : Number(latest.received || 0),
        active_member_count: roster ? roster.members : 0,
        totals_source: hasActiveRoster ? "active_roster" : "latest_clan_snapshot",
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
        const elapsed = Math.max(0, now.getTime() - trackingStart.getTime());
        const windowStart = new Date(trackingStart.getTime() + Math.floor(elapsed / 86400000) * 86400000);
        const firstWindow = elapsed < 86400000;
        const baselineAt = firstWindow ? trackingStart : windowStart;
        const recentStart = new Date(now.getTime() - 10 * 60000);
        const rpcRes = await fetch(base + "/rpc/cod_daily_clan_totals", {
          method: "POST",
          headers: {
            "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify({
            p_clan_tag: clan.tag,
            p_tracking_started_at: trackingStart.toISOString(),
            p_window_start: windowStart.toISOString(),
            p_recent_after: recentStart.toISOString(),
            p_first_window: firstWindow
          })
        });
        if (!rpcRes.ok) return { tag: clan.tag, complete: false };
        const result = await rpcRes.json();
        const total = Array.isArray(result) ? result[0] : result;
        if (!total || total.complete !== true) return { tag: clan.tag, complete: false };
        return {
          tag: clan.tag,
          donated: Number(total.daily_donated),
          received: Number(total.daily_received),
          complete: Number.isFinite(Number(total.daily_donated)) && Number.isFinite(Number(total.daily_received))
        };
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
