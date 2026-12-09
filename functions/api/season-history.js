// Read real COD tracking-period history from Supabase snapshots.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=5, s-maxage=15, stale-while-revalidate=30" };
  if (request.method !== "GET") return Response.json({ ok:false, error:"Method not allowed" }, { status:405, headers });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ ok:false, error:"History service is not configured" }, { status:503, headers });
  const base = env.SUPABASE_URL.replace(/\/$/,"") + "/rest/v1";
  const h = { apikey:env.SUPABASE_SERVICE_ROLE_KEY, Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY, Accept:"application/json" };
  try {
    // Only finalized seasons belong in Season History. Ordinary live snapshots
    // remain available for hourly/daily calculations but are never shown here.
    const [snapRes, freezeRes, clanRes] = await Promise.all([
      fetch(base+"/clan_snapshots?select=clan_tag,season_key,captured_at,clan_rank,donated,received&order=captured_at.desc&limit=10000",{headers:h}),
      fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag,frozen_at,ok&ok=eq.true&order=frozen_at.desc&limit=5000",{headers:h}),
      fetch(base+"/clans?select=tag,name,leader_name,badge_url,tracking_started_at,approved,removed_at",{headers:h})
    ]);
    if (!snapRes.ok || !freezeRes.ok || !clanRes.ok) return Response.json({ok:false,error:"Could not load finalized COD history."},{status:502,headers});
    const [snapshots, freezes, clans] = await Promise.all([snapRes.json(),freezeRes.json(),clanRes.json()]);
    const byTag = new Map(clans.map(c=>[String(c.tag).toUpperCase(),c]));
    const frozen = new Map(freezes.map(f=>[String(f.season_key)+"|"+String(f.clan_tag).toUpperCase(),f]));
    const groups = new Map();
    for (const s of snapshots) {
      const clan = byTag.get(String(s.clan_tag).toUpperCase());
      if (!clan || !clan.approved || clan.removed_at || !clan.tracking_started_at || new Date(s.captured_at)<new Date(clan.tracking_started_at)) continue;
      const rawKey = String(s.season_key || "").trim();
      const key = rawKey.replace(/^COD[-_]/i, "");
      if (!/^\\d{4}-\\d{2}$/.test(key)) continue;
      const groupKey = rawKey+"|"+String(s.clan_tag).toUpperCase();
      const freeze = frozen.get(groupKey);
      if (!freeze) continue;
      // The final clan snapshot is written with the same timestamp as its freeze marker.
      if (new Date(s.captured_at).getTime() !== new Date(freeze.frozen_at).getTime()) continue;
      groups.set(groupKey,{season_key:key,captured_at:s.captured_at,clan_tag:s.clan_tag,name:clan.name||"Unknown Clan",clan_badge_url:clan.badge_url||null,leader:clan.leader_name||"—",donated:Number(s.donated)||0,received:Number(s.received)||0,clan_rank:s.clan_rank});
    }
    const seasons = [...new Set([...groups.values()].map(x=>x.season_key))].sort().reverse();
    const updatedAt=[...groups.values()].reduce((latestTime,row)=>!latestTime||new Date(row.captured_at)>new Date(latestTime)?row.captured_at:latestTime,null);
    const records = [...groups.values()];
    for (const season of seasons) {
      const rows=records.filter(x=>x.season_key===season).sort((a,b)=>b.donated-a.donated);
      rows.forEach((x,i)=>{x.rank=x.clan_rank||i+1;});
    }
    return Response.json({ok:true,seasons,records,period_label:"Admin-controlled COD season period",updated_at:updatedAt},{headers});
  } catch {
    return Response.json({ok:false,error:"History service could not reach Supabase."},{status:502,headers});
  }
}