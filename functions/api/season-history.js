// Read finalized COD history plus a clearly-labelled live view of the current tracking period.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store, no-cache, must-revalidate", "Content-Type": "application/json" };
  const json = (body,status=200) => Response.json(body,{status,headers});
  if (request.method !== "GET") return json({ok:false,error:"Method not allowed"},405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ok:false,error:"History service is not configured"},503);
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try {
    const [finalRes,freezeRes,clanRes,settingsRes,liveRes]=await Promise.all([
      fetch(base+"/cod_season_clan_latest?select=clan_tag,season_key,captured_at,clan_rank,donated,received,member_count&order=captured_at.desc&limit=5000",{headers:h}),
      fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag,frozen_at,ok&ok=eq.true&order=frozen_at.desc&limit=5000",{headers:h}),
      fetch(base+"/clans?select=tag,name,leader_name,badge_url,tracking_started_at,approved,removed_at",{headers:h}),
      fetch(base+"/cod_site_settings?id=eq.1&select=season_key,season_start_at,season_end_at",{headers:h}),
      fetch(base+"/clan_snapshots?select=clan_tag,season_key,captured_at,clan_rank,donated,received,member_count&order=captured_at.desc&limit=5000",{headers:h})
    ]);
    if(![finalRes,freezeRes,clanRes,settingsRes,liveRes].every(r=>r.ok)) return json({ok:false,error:"Could not load COD tracking history."},502);
    const [finalRows,freezes,clans,settingsRows,liveRows]=await Promise.all([finalRes.json(),freezeRes.json(),clanRes.json(),settingsRes.json(),liveRes.json()]);
    const byTag=new Map(clans.map(c=>[String(c.tag).toUpperCase(),c]));
    const frozen=new Map(freezes.map(f=>[String(f.season_key)+"|"+String(f.clan_tag).toUpperCase(),f]));
    const recordsByKey=new Map();
    const addRecord=(s,clan,status)=>{
      const raw=String(s.season_key||"").trim(),key=raw.replace(/^COD[-_]/i,"");
      if(!/^\d{4}-\d{2}$/.test(key))return;
      const row={season_key:key,clan_tag:s.clan_tag,name:clan.name||"Unknown Clan",clan_badge_url:clan.badge_url||null,leader:clan.leader_name||"—",donated:Number(s.donated)||0,received:Number(s.received)||0,clan_rank:s.clan_rank,rank:s.clan_rank||0,status,is_current:status==="In progress",captured_at:s.captured_at};
      recordsByKey.set(raw+"|"+String(s.clan_tag).toUpperCase(),row);
    };
    for(const s of finalRows){
      const clan=byTag.get(String(s.clan_tag).toUpperCase());
      if(!clan||!clan.approved||clan.removed_at||!clan.tracking_started_at||new Date(s.captured_at)<new Date(clan.tracking_started_at))continue;
      const freeze=frozen.get(String(s.season_key)+"|"+String(s.clan_tag).toUpperCase());
      if(!freeze||new Date(s.captured_at).getTime()!==new Date(freeze.frozen_at).getTime())continue;
      addRecord(s,clan,"Completed");
    }
    const currentKey=String(settingsRows[0]?.season_key||"");
    const latestCurrent=new Map();
    for(const s of liveRows){
      if(String(s.season_key)!==currentKey)continue;
      const tag=String(s.clan_tag).toUpperCase(),clan=byTag.get(tag);
      if(!clan||!clan.approved||clan.removed_at||!clan.tracking_started_at||new Date(s.captured_at)<new Date(clan.tracking_started_at))continue;
      const old=latestCurrent.get(tag);
      if(!old||new Date(s.captured_at)>new Date(old.captured_at))latestCurrent.set(tag,s);
    }
    for(const [tag,s] of latestCurrent){
      const clan=byTag.get(tag),key=String(s.season_key)+"|"+tag;
      if(!recordsByKey.has(key))addRecord(s,clan,"In progress");
    }
    const records=[...recordsByKey.values()];
    const seasons=[...new Set(records.map(x=>x.season_key))].sort((a,b)=>b.localeCompare(a));
    const currentDisplay=currentKey.replace(/^COD[-_]/i,"");
    const statusBySeason={};
    for(const season of seasons)statusBySeason[season]=season===currentDisplay?"In progress":"Completed";
    for(const season of seasons){
      const rows=records.filter(x=>x.season_key===season).sort((a,b)=>b.donated-a.donated);
      rows.forEach((x,i)=>{if(!x.rank)x.rank=i+1;});
    }
    const updatedAt=records.reduce((latest,row)=>!latest||new Date(row.captured_at)>new Date(latest)?row.captured_at:latest,null);
    return json({ok:true,seasons,records,season_status:statusBySeason,current_season:currentDisplay||null,period_label:"Verified COD tracking-period records",updated_at:updatedAt});
  } catch {
    return json({ok:false,error:"History service could not reach Supabase."},502);
  }
}