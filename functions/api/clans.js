// Cloudflare Pages Function: read approved COD clans and their latest stored snapshot.
// Reuse the departed-player aggregate input briefly; live clan snapshots remain uncached.
let departedCache = { expiresAt: 0, tagsKey: "", rows: [] };
// Short per-isolate response cache: visitor refreshes should not repeat identical Supabase reads.
let clansApiCache = { expiresAt: 0, payload: null };
// Supabase service-role credentials remain server-side in Cloudflare Pages secrets.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=0, s-maxage=90", "Content-Type": "application/json" };
  // Cache only this public leaderboard response at Cloudflare's edge for 60 seconds.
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
      }, signal: AbortSignal.timeout(10000)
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
        // Aggregate departed-player totals inside Postgres; only one compact row per clan crosses the network.
        const departedRes = await fetch(base + "/rpc/cod_departed_totals", {
          method: "POST",
          headers: {
            "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify({ p_clan_tags: approvedTags }), signal: AbortSignal.timeout(10000)
        });
        if (!departedRes.ok) return Response.json({ clans: [], configured: true, error: "Could not load departed donation totals." }, { status: 502, headers });
        departedRows = await departedRes.json();
        departedCache = { rows: departedRows, tagsKey, expiresAt: Date.now() + 90000 };
      }
    }
    const minusByClan = new Map();
    for (const player of departedRows) {
      const tag = player.clan_tag;
      minusByClan.set(tag, {
        donated: Number(player.donated) || 0,
        player_count: Number(player.player_count) || 0
      });
    }
    const activeRows = rows.filter(row => row.approved === true && !row.removed_at); 
    const banned = rows.filter(row => row.removed_at).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));
    const clans = activeRows.map(row => {
      const snapshots = Array.isArray(row.clan_snapshots) ? row.clan_snapshots : [];
      snapshots.sort((a,b) => String(b.captured_at).localeCompare(String(a.captured_at)));
      const latest = snapshots[0] || {};
      const minus = minusByClan.get(row.tag) || { donated: 0, player_count: 0 };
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
        minus_player_count: minus.player_count,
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
      const trackedClans=clans.filter(c=>c.tracking_started_at && Number.isFinite(new Date(c.tracking_started_at).getTime()));
      const cacheHeaders={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
      const work=await Promise.all(trackedClans.map(async clan=>{
        const trackingStart=new Date(clan.tracking_started_at);
        const firstWindow=trackingStart>windowStart;
        const baselineAt=firstWindow?trackingStart:windowStart;
        const cacheUrl=base+"/cod_daily_clan_totals_cache?select=daily_donated,daily_received,calculated_at,window_start&clan_tag=eq."+encodeURIComponent(clan.tag)+"&window_start=eq."+encodeURIComponent(baselineAt.toISOString())+"&limit=1";
        try{
          const response=await fetch(cacheUrl,{headers:cacheHeaders,cache:"no-store",signal:AbortSignal.timeout(8000)});
          if(!response.ok)return {clan,trackingStart,firstWindow,baselineAt,cached:null};
          const rows=await response.json();
          return {clan,trackingStart,firstWindow,baselineAt,cached:rows[0]||null};
        }catch{return {clan,trackingStart,firstWindow,baselineAt,cached:null};}
      }));
      const totals=[];
      const pending=work.filter(item=>{
        const age=item.cached?.calculated_at?Date.now()-new Date(item.cached.calculated_at).getTime():Infinity;
        if(item.cached&&age>=0&&age<=75000&&Number.isFinite(Number(item.cached.daily_donated))&&Number.isFinite(Number(item.cached.daily_received))){
          totals.push({tag:item.clan.tag,donated:Number(item.cached.daily_donated),received:Number(item.cached.daily_received),complete:true,stale:false});
          return false;
        }
        return true;
      });
      if(pending.length){
        const batchItems=pending.map(item=>({
          tag:item.clan.tag,p_clan_tag:item.clan.tag,
          p_tracking_started_at:item.trackingStart.toISOString(),
          p_window_start:item.baselineAt.toISOString(),
          p_recent_after:recentStart.toISOString(),
          p_first_window:item.firstWindow
        }));
        const batchResponse=await fetch(base+"/rpc/cod_daily_clan_totals_batch",{
          method:"POST",headers:{...cacheHeaders,"Content-Type":"application/json"},
          body:JSON.stringify({p_items:batchItems}),signal:AbortSignal.timeout(10000)
        });
        let batchRows=[];
        if(batchResponse.ok){
          const payload=await batchResponse.json();
          batchRows=Array.isArray(payload)?payload:[];
        }
        const byTag=new Map(batchRows.map(row=>[String(row.tag||"").toUpperCase(),row]));
        const cacheWrites=[];
        for(const item of pending){
          const result=byTag.get(String(item.clan.tag).toUpperCase());
          if(result?.complete===true&&Number.isFinite(Number(result.daily_donated))&&Number.isFinite(Number(result.daily_received))){
            const donated=Number(result.daily_donated),received=Number(result.daily_received);
            totals.push({tag:item.clan.tag,donated,received,complete:true,stale:false});
            cacheWrites.push({clan_tag:item.clan.tag,window_start:item.baselineAt.toISOString(),daily_donated:donated,daily_received:received,calculated_at:now.toISOString()});
          }else{
            const cached=item.cached;
            const age=cached?.calculated_at?Date.now()-new Date(cached.calculated_at).getTime():Infinity;
            if(cached&&age>=0&&age<=90000&&Number.isFinite(Number(cached.daily_donated))&&Number.isFinite(Number(cached.daily_received))){
              totals.push({tag:item.clan.tag,donated:Number(cached.daily_donated),received:Number(cached.daily_received),complete:true,stale:true});
            }else totals.push({tag:item.clan.tag,complete:false});
          }
        }
        if(cacheWrites.length){
          try{
            await fetch(base+"/cod_daily_clan_totals_cache?on_conflict=clan_tag,window_start",{
              method:"POST",headers:{...cacheHeaders,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},
              body:JSON.stringify(cacheWrites)
            });
          }catch{}
        }
      }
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
    clansApiCache = { payload, expiresAt: Date.now() + 90000 };
    const response = Response.json(payload, { headers });
    try { await caches.default.put(cacheKey, response.clone()); } catch {}
    return response;
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
