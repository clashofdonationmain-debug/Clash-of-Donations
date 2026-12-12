// Cloudflare Pages Function: read approved COD clans and their latest stored snapshot.
// Reuse the departed-player aggregate input briefly; live clan snapshots remain uncached.
let departedCache = { expiresAt: 0, tagsKey: "", rows: [] };
// Short per-isolate response cache: visitor refreshes should not repeat identical Supabase reads.
let clansApiCache = { expiresAt: 0, payload: null };
// Supabase service-role credentials remain server-side in Cloudflare Pages secrets.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=0, s-maxage=45", "Content-Type": "application/json" };
  // Cache only this public leaderboard response at Cloudflare's edge for 45 seconds.
  // This is separate from Supabase and does not cache sync writes or private endpoints.
  const cacheKey = new Request(new URL(request.url).toString(), { method: "GET" });
  try {
    const edgeHit = await caches.default.match(cacheKey);
    if (edgeHit) return edgeHit;
  } catch {}
  if (request.method !== "GET") {
    return Response.json({ clans: [], configured: false, error: "Method not allowed" }, { status: 405, headers });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ clans: [], configured: false, message: "Supabase secrets are not configured." }, { headers });
  }
  if (clansApiCache.payload && clansApiCache.expiresAt > Date.now()) {
    return Response.json(clansApiCache.payload, { headers });
  }
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
  const url = base + "/clans?select=tag,name,leader_name,description,category,badge_url,approved,removed_at,tracking_started_at,clan_snapshots(donated,received,captured_at)&clan_snapshots.order=captured_at.desc&clan_snapshots.limit=1&order=name.asc";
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
    const approvedTags = rows.filter(row => row.approved === true).map(row => row.tag);
    let departedRows = [];
    if (approvedTags.length) {
      const tagsKey = approvedTags.slice().sort().join(",");
      if (departedCache.expiresAt > Date.now() && departedCache.tagsKey === tagsKey) {
        departedRows = departedCache.rows;
      } else {
        const inTags = "(" + approvedTags.map(tag => '"' + String(tag).replace(/"/g, '') + '"').join(",") + ")";
        // Only the two fields needed for the clan-level total; skip zero/negative rows.
        const departedUrl = base + "/cod_departed_members?select=clan_tag,donations_at_leave&clan_tag=in." + encodeURIComponent(inTags) + "&donations_at_leave=gt.0&order=left_at.desc&limit=10000";
        const departedRes = await fetch(departedUrl, { headers: {
          "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
          "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          "Accept": "application/json"
        }});
        if (!departedRes.ok) return Response.json({ clans: [], configured: true, error: "Could not load departed player records." }, { status: 502, headers });
        departedRows = await departedRes.json();
        departedCache = { rows: departedRows, tagsKey, expiresAt: Date.now() + 60000 };
      }
    }
    const minusByClan = new Map();
    for (const player of departedRows) {
      if (!(Number(player.donations_at_leave) > 0)) continue;
      const tag = player.clan_tag;
      const totals = minusByClan.get(tag) || { donated: 0, players: [] };
      totals.donated += Math.max(0, Number(player.donations_at_leave) || 0);
      totals.players.push(player);
      minusByClan.set(tag, totals);
    }
    const activeRows = rows.filter(row => row.approved === true && !row.removed_at); 
    const banned = rows.filter(row => row.removed_at).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));
    const clans = activeRows.map(row => {
      const snapshots = Array.isArray(row.clan_snapshots) ? row.clan_snapshots : [];
      snapshots.sort((a,b) => String(b.captured_at).localeCompare(String(a.captured_at)));
      const latest = snapshots[0] || {};
      const minus = minusByClan.get(row.tag) || { donated: 0, players: [] };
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
        minus_donated: minus.donated,
        minus_player_count: minus.players.length,
        daily_donated: null,
        daily_received: null,
        captured_at: latest.captured_at || null
      };
    });

    // Daily COD totals reset at 10:30 AM Asia/Kolkata for every approved clan.
    const indiaParts = date => {
      const out = {};
      for (const part of new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date)) {
        if (part.type !== "literal") out[part.type] = Number(part.value);
      }
      return out;
    };
    const indiaTime = (parts,hour,minute) => new Date(Date.UTC(parts.year,parts.month-1,parts.day,hour,minute)-330*60000);
    if (clans.length) {
      const now = new Date();
      const today = indiaParts(now);
      const todayReset = indiaTime(today,10,30);
      const windowStart = now >= todayReset ? todayReset : new Date(todayReset.getTime()-86400000);
      const recentStart = new Date(now.getTime()-15*60000);
      const totals = await Promise.all(clans.filter(c=>c.tracking_started_at && Number.isFinite(new Date(c.tracking_started_at).getTime())).map(async clan => {
        const trackingStart = new Date(clan.tracking_started_at);
        const firstWindow = trackingStart > windowStart;
        const baselineAt = firstWindow ? trackingStart : windowStart;
        const cacheHeaders={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
        // Reuse a verified result for at most 75 seconds. This keeps the
        // leaderboard fresh within the 90-second refresh target while avoiding
        // one expensive snapshot RPC per clan for every visitor request.
        const cacheUrl=base+"/cod_daily_clan_totals_cache?select=daily_donated,daily_received,calculated_at,window_start&clan_tag=eq."+encodeURIComponent(clan.tag)+"&window_start=eq."+encodeURIComponent(baselineAt.toISOString())+"&limit=1";
        const readRows=async url=>{const cacheRes=await fetch(url,{headers:cacheHeaders,cache:"no-store"});if(!cacheRes.ok)return null;const rows=await cacheRes.json();return rows[0]||null;};
        const readCache=async()=>await readRows(cacheUrl);
        const cachedBeforeRpc=await readCache();
        const cachedAge=cachedBeforeRpc?.calculated_at?Date.now()-new Date(cachedBeforeRpc.calculated_at).getTime():Infinity;
        if(cachedBeforeRpc && cachedAge>=0 && cachedAge<=75000 &&
          Number.isFinite(Number(cachedBeforeRpc.daily_donated)) && Number.isFinite(Number(cachedBeforeRpc.daily_received))) {
          return {tag:clan.tag,donated:Number(cachedBeforeRpc.daily_donated),received:Number(cachedBeforeRpc.daily_received),complete:true,stale:false,cached_at:cachedBeforeRpc.calculated_at};
        }
        const rpcRes = await fetch(base + "/rpc/cod_daily_clan_totals", {
          method:"POST",
          headers:{
            "apikey":env.SUPABASE_SERVICE_ROLE_KEY,
            "Authorization":"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type":"application/json",
            "Accept":"application/json"
          },
          body:JSON.stringify({
            p_clan_tag:clan.tag,
            p_tracking_started_at:trackingStart.toISOString(),
            p_window_start:baselineAt.toISOString(),
            p_recent_after:recentStart.toISOString(),
            p_first_window:firstWindow
          })
        });
        if (rpcRes.ok) {
          const result=await rpcRes.json();
          const total=Array.isArray(result)?result[0]:result;
          if (total && total.complete===true && Number.isFinite(Number(total.daily_donated)) && Number.isFinite(Number(total.daily_received))) {
            const savedAt=new Date().toISOString();
            await fetch(base+"/cod_daily_clan_totals_cache?on_conflict=clan_tag,window_start",{
              method:"POST",
              headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},
              body:JSON.stringify({clan_tag:clan.tag,window_start:baselineAt.toISOString(),daily_donated:Number(total.daily_donated),daily_received:Number(total.daily_received),calculated_at:savedAt})
            });
            return {tag:clan.tag,donated:Number(total.daily_donated),received:Number(total.daily_received),complete:true,stale:false};
          }
        }
        // Only use a cache from this exact 10:30 AM IST reset window, and
        // only when it is very recent. Never show yesterday's daily total
        // as today's value when the live calculation is unavailable.
        const cached=await readCache();
        const cacheAge=cached?.calculated_at?Date.now()-new Date(cached.calculated_at).getTime():Infinity;
        if(cached && cacheAge>=0 && cacheAge<=90000 &&
          Number.isFinite(Number(cached.daily_donated)) && Number.isFinite(Number(cached.daily_received))) {
          return {
            tag:clan.tag,
            donated:Number(cached.daily_donated),
            received:Number(cached.daily_received),
            complete:true,
            stale:true,
            cached_window_start:cached.window_start||null,
            cached_at:cached.calculated_at||null
          };
        }
        return {tag:clan.tag,complete:false};
      }));
      for (const total of totals) {
        const clan=clans.find(c=>c.tag===total.tag);
        if (clan && total.complete) {
          clan.daily_donated=total.donated;
          clan.daily_received=total.received;
          clan.daily_is_stale=total.stale===true;
        }
      }
    }
    const payload = { clans, banned, configured: true };
    clansApiCache = { payload, expiresAt: Date.now() + 45000 };
    const response = Response.json(payload, { headers });
    try { await caches.default.put(cacheKey, response.clone()); } catch {}
    return response;
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
