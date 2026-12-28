// Cloudflare Pages Function: always read the latest stored COD snapshot from Supabase.
let departedCache = { expiresAt: 0, tagsKey: "", rows: [] };
// Supabase service-role credentials remain server-side in Cloudflare Pages secrets.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", "Content-Type": "application/json" };
  if (request.method !== "GET") {
    return Response.json({ clans: [], configured: false, error: "Method not allowed" }, { status: 405, headers });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ clans: [], configured: false, message: "Supabase secrets are not configured." }, { headers });
  }
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
  const dbHeaders = {
    "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
    "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
    "Accept": "application/json"
  };
  const url = base + "/clans?select=tag,name,leader_name,description,category,badge_url,approved,removed_at,tracking_started_at&order=name.asc";
  try {
    const upstream = await fetch(url, { headers: dbHeaders, signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return Response.json({ clans: [], configured: true, error: "Supabase clan query failed." }, { status: 502, headers });
    }
    const rows = await upstream.json();
    // Fetch only the latest snapshots for the approved clan tags. Avoid embedding the
    // 42k-row snapshot history into the clans query, which can stall Pages Functions.
    const activeTags = rows.filter(row => row.approved === true && !row.removed_at).map(row => row.tag);
    // These four independent lookups used to run sequentially. Run them together
    // to reduce origin latency and the chance of a stacked timeout becoming a 502.
    // Optional status/snapshot/season data remains best-effort; clan rows stay authoritative.
    const approvedTags = rows.filter(row => row.approved === true).map(row => row.tag);
    const syncCheckedAtByTag = new Map();
    const snapshotByTag = new Map();
    let departedRows = [];
    let seasonTotalsRows = [];

    const tagFilter = activeTags.map(tag => '"' + String(tag).replace(/"/g, '') + '"').join(",");
    const syncStatusPromise = activeTags.length ? (async () => {
      try {
        const syncStatusUrl = base + "/cod_sync_status?select=clan_tag,checked_at,ok&clan_tag=in.(" + encodeURIComponent(tagFilter) + ")";
        const response = await fetch(syncStatusUrl, { headers: dbHeaders, signal: AbortSignal.timeout(4000) });
        if (!response.ok) return;
        const syncRows = await response.json();
        for (const status of syncRows) {
          if (status.ok === true && status.checked_at) syncCheckedAtByTag.set(status.clan_tag, status.checked_at);
        }
      } catch {}
    })() : Promise.resolve();

    const snapshotPromise = activeTags.length ? (async () => {
      try {
        const snapshotUrl = base + "/clan_snapshots?select=clan_tag,donated,received,captured_at&clan_tag=in.(" + encodeURIComponent(tagFilter) + ")&order=captured_at.desc&limit=5000";
        const response = await fetch(snapshotUrl, { headers: dbHeaders, signal: AbortSignal.timeout(5000) });
        if (!response.ok) return;
        const snapshots = await response.json();
        for (const snapshot of snapshots) {
          if (!snapshotByTag.has(snapshot.clan_tag)) snapshotByTag.set(snapshot.clan_tag, snapshot);
        }
      } catch {}
    })() : Promise.resolve();

    const departedPromise = approvedTags.length ? (async () => {
      const tagsKey = approvedTags.slice().sort().join(",") + ":verified-minus-v2";
      if (departedCache.expiresAt > Date.now() && departedCache.tagsKey === tagsKey) {
        departedRows = departedCache.rows;
        return;
      }
      try {
        const response = await fetch(base + "/rpc/cod_departed_totals", {
          method: "POST",
          headers: { ...dbHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ p_clan_tags: approvedTags }),
          signal: AbortSignal.timeout(4000)
        });
        if (response.ok) {
          const payload = await response.json();
          departedRows = Array.isArray(payload) ? payload : [];
          departedCache = { rows: departedRows, tagsKey, expiresAt: Date.now() + 5000 };
        } else {
          departedRows = [];
          departedCache = { rows: [], tagsKey, expiresAt: Date.now() + 3000 };
        }
      } catch {
        departedRows = [];
        departedCache = { rows: [], tagsKey, expiresAt: Date.now() + 3000 };
      }
    })() : Promise.resolve();

    const seasonTotalsPromise = (async () => {
      try {
        const response = await fetch(base + "/rpc/cod_season_clan_totals", {
          method: "POST", headers: { ...dbHeaders, "Content-Type": "application/json" },
          body: "{}", signal: AbortSignal.timeout(5000)
        });
        if (response.ok) {
          const payload = await response.json();
          seasonTotalsRows = Array.isArray(payload) ? payload : [];
        }
      } catch {}
    })();

    await Promise.all([syncStatusPromise, snapshotPromise, departedPromise, seasonTotalsPromise]);
    const minusByClan = new Map();
    for (const player of departedRows) {
      const tag = player.clan_tag;
      minusByClan.set(tag, {
        donated: Number(player.donated) || 0,
        player_count: Number(player.player_count) || 0
      });
    }
    // Clan Total includes current members only; departed contributions are shown separately as Minus Donation.
    let seasonTotalsRows=[];
    try{
      const seasonTotalsRes=await fetch(base+"/rpc/cod_season_clan_totals",{
        method:"POST",headers:{...dbHeaders,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(5000)
      });
      if(seasonTotalsRes.ok){const payload=await seasonTotalsRes.json();seasonTotalsRows=Array.isArray(payload)?payload:[];}
    }catch{}
    const seasonTotalsByClan=new Map(seasonTotalsRows.map(x=>[String(x.clan_tag||"").toUpperCase(),x]));
    const activeRows = rows.filter(row => row.approved === true && !row.removed_at); 
    const banned = rows.filter(row => row.removed_at).map(row => ({tag:row.tag,name:row.name,badge_url:row.badge_url||null,removed_at:row.removed_at}));
    const clans = activeRows.map(row => {
      const latest = snapshotByTag.get(row.tag) || {};
      const minus = minusByClan.get(row.tag) || { donated: 0, player_count: 0 };
      const seasonTotal = seasonTotalsByClan.get(String(row.tag||"").toUpperCase());
      return {
        tag: row.tag,
        badge_url: row.badge_url || null,
        name: row.name,
        leader: row.leader_name || "—",
        description: row.description || "",
        category: row.category || "ac",
        tracking_started_at: row.tracking_started_at || null,
        // Never substitute raw Supercell cumulative counters when the COD
        // season-total RPC is unavailable; unknown is safer than a false total.
        donated: seasonTotal ? Number(seasonTotal.donated)||0 : null,
        received: seasonTotal ? Number(seasonTotal.received)||0 : null,
        season_totals_complete: !!seasonTotal,
        minus_donated: minus.donated,
        minus_player_count: minus.player_count,
        daily_donated: null,
        daily_received: null,
        // Prefer the successful API check timestamp; snapshot rows are intentionally
        // written less often when values have not changed.
        captured_at: syncCheckedAtByTag.get(row.tag) || latest.captured_at || null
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
    try {
      if (clans.length) {
        const now = new Date();
        const today = indiaParts(now);
        const todayReset = indiaTime(today,10,30);
        const windowStart = now >= todayReset ? todayReset : new Date(todayReset.getTime()-86400000);
        const recentStart = new Date(now.getTime()-15*60000);
        const trackedClans=clans.filter(c=>c.tracking_started_at && Number.isFinite(new Date(c.tracking_started_at).getTime()));
        const cacheHeaders={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
        // Read all per-clan daily cache entries in one REST request instead of
        // issuing one request per clan. The exact (clan_tag, window_start) pairs
        // preserve different tracking-start baselines without broad cache reads.
        const work=trackedClans.map(clan=>{
          const trackingStart=new Date(clan.tracking_started_at);
          const firstWindow=trackingStart>windowStart;
          const baselineAt=firstWindow?trackingStart:windowStart;
          return {clan,trackingStart,firstWindow,baselineAt,cached:null};
        });
        if(work.length){
          try{
            const clauses=work.map(item=>"and(clan_tag.eq."+item.clan.tag+",window_start.eq."+item.baselineAt.toISOString()+")");
            const cacheUrl=base+"/cod_daily_clan_totals_cache?select=clan_tag,daily_donated,daily_received,calculated_at,window_start&or=("+encodeURIComponent(clauses.join(","))+")";
            const response=await fetch(cacheUrl,{headers:cacheHeaders,cache:"no-store",signal:AbortSignal.timeout(3000)});
            if(response.ok){
              const cacheRows=await response.json();
              const cacheByKey=new Map(cacheRows.map(row=>[String(row.clan_tag)+"|"+String(new Date(row.window_start).getTime()),row]));
              for(const item of work){
                item.cached=cacheByKey.get(String(item.clan.tag)+"|"+String(item.baselineAt.getTime()))||null;
              }
            }
          }catch{
            // A cache-read failure falls through to the existing authoritative batch RPC.
          }
        }
        const totals=[];
        const pending=work.filter(item=>{
          const age=item.cached?.calculated_at?Date.now()-new Date(item.cached.calculated_at).getTime():Infinity;
          if(item.cached&&age>=0&&age<=15000&&Number.isFinite(Number(item.cached.daily_donated))&&Number.isFinite(Number(item.cached.daily_received))){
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
            body:JSON.stringify({p_items:batchItems}),signal:AbortSignal.timeout(4000)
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
              if(cached&&age>=0&&age<=30000&&Number.isFinite(Number(cached.daily_donated))&&Number.isFinite(Number(cached.daily_received))){
                totals.push({tag:item.clan.tag,donated:Number(cached.daily_donated),received:Number(cached.daily_received),complete:true,stale:true});
              }else totals.push({tag:item.clan.tag,complete:false});
            }
          }
          if(cacheWrites.length){
            // Cache persistence is best-effort: never hold up the leaderboard response for it.
            fetch(base+"/cod_daily_clan_totals_cache?on_conflict=clan_tag,window_start",{
              method:"POST",headers:{...cacheHeaders,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},
              body:JSON.stringify(cacheWrites),signal:AbortSignal.timeout(2000)
            }).catch(()=>{});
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
  
    } catch {
      // Daily totals are supplemental; never let their failure hide verified clans.
    }
    const payload = { clans, banned, configured: true };
    return Response.json(payload, { headers });
  } catch {
    return Response.json({ clans: [], configured: true, error: "Could not reach Supabase." }, { status: 502, headers });
  }
}
