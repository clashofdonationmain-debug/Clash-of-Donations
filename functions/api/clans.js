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

    // Only compare a complete, recent player snapshot with a baseline
    // immediately before the 10:30 AM IST reset. Never publish partial totals.
    if (clans.length) {
      const now = new Date();
      const ist = new Date(now.getTime() + 330 * 60000);
      const y = ist.getUTCFullYear(), m = ist.getUTCMonth(), d = ist.getUTCDate();
      let reset = new Date(Date.UTC(y, m, d, 10, 30) - 330 * 60000);
      if (now < reset) reset = new Date(reset.getTime() - 86400000);
      const recentStart = new Date(now.getTime() - 5 * 60000);
      const baselineStart = new Date(reset.getTime() - 3 * 60000);
      const tags = clans.map(c => c.tag).filter(Boolean);
      const filter = "in.(" + tags.join(",") + ")";
      const query = "/player_snapshots?select=clan_tag,player_tag,donations,donations_received,captured_at&clan_tag=" +
        encodeURIComponent(filter);
      const headers = {
        "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "Accept": "application/json"
      };
      const [currentRes, baselineRes] = await Promise.all([
        fetch(base + query + "&captured_at=gte." + encodeURIComponent(recentStart.toISOString()) +
          "&captured_at=lte." + encodeURIComponent(new Date(now.getTime() + 60000).toISOString()) +
          "&order=captured_at.desc&limit=10000", { headers }),
        fetch(base + query + "&captured_at=gte." + encodeURIComponent(baselineStart.toISOString()) +
          "&captured_at=lte." + encodeURIComponent(reset.toISOString()) +
          "&order=captured_at.desc&limit=10000", { headers })
      ]);
      if (currentRes.ok && baselineRes.ok) {
        const [currentRows, baselineRows] = await Promise.all([currentRes.json(), baselineRes.json()]);
        const current = new Map(), baseline = new Map();
        const keyOf = r => String(r.clan_tag || "") + "|" + String(r.player_tag || "").toUpperCase();
        for (const r of currentRows) {
          const key = keyOf(r), time = new Date(r.captured_at).getTime();
          if (!key.endsWith("|") && Number.isFinite(time)) {
            const old = current.get(key);
            if (!old || time > new Date(old.captured_at).getTime()) current.set(key, r);
          }
        }
        for (const r of baselineRows) {
          const key = keyOf(r), time = new Date(r.captured_at).getTime();
          if (!key.endsWith("|") && Number.isFinite(time) && !baseline.has(key)) baseline.set(key, r);
        }
        const totals = new Map(clans.map(c => [c.tag, { donated: 0, received: 0, players: 0, complete: true }]));
        for (const [key, latest] of current) {
          const [clanTag] = key.split("|");
          const total = totals.get(clanTag);
          if (!total) continue;
          const latestTime = new Date(latest.captured_at).getTime();
          if (!Number.isFinite(latestTime) || now.getTime() - latestTime > 5 * 60000 ||
              latestTime > now.getTime() + 60000) {
            total.complete = false;
            continue;
          }
          total.players++;
          const prior = baseline.get(key);
          if (!prior) {
            total.complete = false;
            continue;
          }
          const priorTime = new Date(prior.captured_at).getTime();
          const donated = Number(latest.donations), oldDonated = Number(prior.donations);
          const received = Number(latest.donations_received), oldReceived = Number(prior.donations_received);
          if (!Number.isFinite(priorTime) || priorTime > reset.getTime() ||
              priorTime < baselineStart.getTime() || priorTime >= latestTime ||
              !Number.isFinite(donated) || !Number.isFinite(oldDonated) || donated < oldDonated ||
              !Number.isFinite(received) || !Number.isFinite(oldReceived) || received < oldReceived) {
            total.complete = false;
            continue;
          }
          total.donated += donated - oldDonated;
          total.received += received - oldReceived;
        }
        for (const clan of clans) {
          const total = totals.get(clan.tag);
          // Publish only when every currently snapshotted member has a valid
          // before-reset baseline and a fresh after-reset snapshot.
          if (total && total.complete && total.players > 0) {
            clan.daily_donated = total.donated;
            clan.daily_received = total.received;
          }
        }
      }
    }
    return Response.json({ clans, banned, configured: true }, { headers });
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
