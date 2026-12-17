// Only expose a COD season after the sync worker has completed its full-season freeze and rolled to the next season.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=60", "Content-Type": "application/json" };
  const json = (body,status=200) => Response.json(body,{status,headers});
  if (request.method !== "GET") return json({ok:false,error:"Method not allowed"},405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ok:false,error:"History service is not configured"},503);
  const cacheKey = new Request(new URL(request.url).toString(), { method: "GET" });
  try { const cached = await caches.default.match(cacheKey); if (cached) return cached; } catch {}
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try {
    const [finalRes,freezeRes,clanRes,settingsRes]=await Promise.all([
      fetch(base+"/cod_season_clan_latest?select=clan_tag,season_key,captured_at,clan_rank,clan_name,leader_name,badge_url,donated,received,member_count&order=captured_at.desc&limit=5000",{headers:h}),
      fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag,frozen_at,ok&ok=eq.true&order=frozen_at.desc&limit=5000",{headers:h}),
      fetch(base+"/clans?select=tag,name,leader_name,badge_url,tracking_started_at,approved,removed_at",{headers:h}),
      fetch(base+"/cod_site_settings?id=eq.1&select=season_key",{headers:h})
    ]);
    if(![finalRes,freezeRes,clanRes,settingsRes].every(r=>r.ok)) return json({ok:false,error:"Could not load COD tracking history."},502);
    const [finalRows,freezes,clans,settingsRows]=await Promise.all([finalRes.json(),freezeRes.json(),clanRes.json(),settingsRes.json()]);
    const byTag=new Map(clans.map(c=>[String(c.tag).toUpperCase(),c]));
    const frozen=new Map(freezes.map(f=>[String(f.season_key)+"|"+String(f.clan_tag).toUpperCase(),f]));
    const currentKey=String(settingsRows[0]?.season_key||"").replace(/^COD[-_]/i,"");
    const recordsByKey=new Map();
    for(const s of finalRows){
      const raw=String(s.season_key||"").trim(),season=raw.replace(/^COD[-_]/i,"");
      if(!/^\d{4}-\d{2}$/.test(season)||season===currentKey)continue;
      const tag=String(s.clan_tag).toUpperCase(),clan=byTag.get(tag);
      const hasFrozenIdentity=Boolean(s.clan_name);
      // New snapshots carry their own identity and remain visible if a clan is later removed.
      // Legacy snapshots need a live clan row and a valid tracking-start boundary.
      if(!hasFrozenIdentity&&(!clan||!clan.tracking_started_at||new Date(s.captured_at)<new Date(clan.tracking_started_at)))continue;
      const freeze=frozen.get(String(s.season_key)+"|"+tag);
      if(!freeze||new Date(s.captured_at).getTime()!==new Date(freeze.frozen_at).getTime())continue;
      recordsByKey.set(season+"|"+tag,{season_key:season,clan_tag:s.clan_tag,name:s.clan_name||clan?.name||"Unknown Clan",clan_badge_url:s.badge_url||clan?.badge_url||null,leader:s.leader_name||clan?.leader_name||"—",donated:Number(s.donated)||0,received:Number(s.received)||0,clan_rank:s.clan_rank,rank:s.clan_rank||0,status:"Completed",is_current:false,captured_at:s.captured_at});
    }
    const allRecords=[...recordsByKey.values()];
    // Keep a rolling window of the three most recent completed calendar seasons.
    // The current in-progress season is excluded until its verified freeze completes.
    const currentMonth=/^[0-9]{4}-[0-9]{2}$/.test(currentKey)?new Date(currentKey+'-01T00:00:00Z'):null;
    const cutoffMonth=currentMonth?new Date(Date.UTC(currentMonth.getUTCFullYear(),currentMonth.getUTCMonth()-3,1)):null;
    const retainedRecords=cutoffMonth?allRecords.filter(x=>{const d=new Date(x.season_key+'-01T00:00:00Z');return Number.isFinite(d.getTime())&&d>=cutoffMonth;}):allRecords;
    const seasons=[...new Set(retainedRecords.map(x=>x.season_key))].sort((a,b)=>b.localeCompare(a));
    const records=retainedRecords;
    const statusBySeason={};
    for(const season of seasons){statusBySeason[season]="Completed";records.filter(x=>x.season_key===season).sort((a,b)=>b.donated-a.donated).forEach((x,i)=>{if(!x.rank)x.rank=i+1;});}
    const updatedAt=records.reduce((latest,row)=>!latest||new Date(row.captured_at)>new Date(latest)?row.captured_at:latest,null);
    const response = json({ok:true,seasons,records,season_status:statusBySeason,current_season:currentKey||null,period_label:"Latest three completed COD seasons",updated_at:updatedAt});
    try { await caches.default.put(cacheKey, response.clone()); } catch {}
    return response;
  } catch { return json({ok:false,error:"History service could not reach Supabase."},502); }
}