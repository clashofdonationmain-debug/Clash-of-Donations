// Only expose a COD season after the sync worker has completed its full-season freeze and rolled to the next season.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", "Content-Type": "application/json" };
  const json = (body,status=200) => Response.json(body,{status,headers});
  if (request.method !== "GET") return json({ok:false,error:"Method not allowed"},405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ok:false,error:"History service is not configured"},503);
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
    const currentDbKey=String(settingsRows[0]?.season_key||"").trim();
    const currentKey=currentDbKey.replace(/^COD[-_]/i,"");
    const recordsByKey=new Map();
    // The in-progress season is live data, not a completed archive. Build its
    // rows from current COD member baselines and require a current-season clan
    // snapshot so a newly approved/unpolled clan is not shown as verified.
    if(/^COD[-_]\\d{4}-\\d{2}$/.test(currentDbKey)){
      const [liveTotalsRes,liveSnapshotsRes]=await Promise.all([
        fetch(base+"/rpc/cod_season_clan_totals",{method:"POST",headers:{...h,"Content-Type":"application/json"},body:"{}"}),
        fetch(base+"/clan_snapshots?select=clan_tag,captured_at&season_key=eq."+encodeURIComponent(currentDbKey)+"&order=captured_at.desc&limit=5000",{headers:h})
      ]);
      if(!liveTotalsRes.ok||!liveSnapshotsRes.ok)return json({ok:false,error:"Could not load live COD season totals."},502);
      const [liveTotals,liveSnapshots]=await Promise.all([liveTotalsRes.json(),liveSnapshotsRes.json()]);
      const latestLiveSnapshot=new Map();
      for(const row of liveSnapshots){const tag=String(row.clan_tag||"").toUpperCase();if(!latestLiveSnapshot.has(tag))latestLiveSnapshot.set(tag,row);}
      for(const total of liveTotals){
        const tag=String(total.clan_tag||"").toUpperCase(),clan=byTag.get(tag),snapshot=latestLiveSnapshot.get(tag);
        if(!clan||clan.approved!==true||clan.removed_at||!clan.tracking_started_at||!snapshot)continue;
        recordsByKey.set(currentKey+"|"+tag,{season_key:currentKey,clan_tag:clan.tag,name:clan.name||"Unknown Clan",clan_badge_url:clan.badge_url||null,leader:clan.leader_name||"—",donated:Number(total.donated)||0,received:Number(total.received)||0,clan_rank:null,rank:0,status:"In progress",is_current:true,captured_at:snapshot.captured_at});
      }
    }
    for(const s of finalRows){
      const raw=String(s.season_key||"").trim(),season=raw.replace(/^COD[-_]/i,"");
      if(!/^\d{4}-\d{2}$/.test(season)||season===currentKey)continue;
      // This frozen month predates the corrected baselines; do not publish unverifiable totals.
      if(season==="2026-12")continue;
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
    for(const season of seasons){statusBySeason[season]=season===currentKey?"In progress":"Completed";records.filter(x=>x.season_key===season).sort((a,b)=>b.donated-a.donated).forEach((x,i)=>{if(!x.rank)x.rank=i+1;});}
    const updatedAt=records.reduce((latest,row)=>!latest||new Date(row.captured_at)>new Date(latest)?row.captured_at:latest,null);
    return json({ok:true,seasons,records,season_status:statusBySeason,current_season:currentKey||null,period_label:"Current season + latest three completed COD seasons",unverified_seasons:["2026-12"],history_note:currentKey?"Current COD season "+currentKey+" is live. December 2026 remains hidden because its original player baselines were not preserved.":"December 2026 is hidden because its original player baselines were not preserved, so its totals cannot be verified.",updated_at:updatedAt});
  } catch { return json({ok:false,error:"History service could not reach Supabase."},502); }
}