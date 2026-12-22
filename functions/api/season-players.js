// Return the frozen top 10 player donation counters for a completed COD season and clan.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=86400", "Content-Type": "application/json" };
  const json=(body,status=200)=>Response.json(body,{status,headers});
  if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Player history service is not configured"},503);
  const url=new URL(request.url),season=String(url.searchParams.get("season")||"").trim().replace(/^COD[-_]/i,""),clanTag=String(url.searchParams.get("clan_tag")||"").toUpperCase();
  const cacheKey=new Request(url.toString(),{method:"GET"});
  try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}catch{}
  if(!/^\d{4}-\d{2}$/.test(season)||!/^#[0289PYLQGRJCUV]{3,15}$/.test(clanTag))return json({ok:false,error:"A valid COD season and clan tag are required."},400);
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try{
    const [settingsRes,clanRes,freezeRes]=await Promise.all([
      fetch(base+"/cod_site_settings?id=eq.1&select=season_key",{headers:h}),
      fetch(base+"/clans?select=tag,name,tracking_started_at,approved,removed_at&tag=eq."+encodeURIComponent(clanTag)+"&limit=1",{headers:h}),
      fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag,frozen_at,ok&season_key=eq.COD-"+encodeURIComponent(season)+"&clan_tag=eq."+encodeURIComponent(clanTag)+"&ok=eq.true&limit=1",{headers:h}),
    ]);
    if(![settingsRes,clanRes,freezeRes].every(r=>r.ok))return json({ok:false,error:"Could not load frozen season player records."},502);
    const [settings,clans,freezes]=await Promise.all([settingsRes.json(),clanRes.json(),freezeRes.json()]);
    const current=String(settings[0]?.season_key||"").replace(/^COD[-_]/i,"");
    if(current===season)return json({ok:false,error:"This COD season is still running. Top 10 players will appear after the season is completed."},409);
    const clan=clans[0],freeze=freezes[0];
    if(!clan||!clan.tracking_started_at)return json({ok:false,error:"This clan has no COD tracking history."},404);
    if(!freeze)return json({ok:false,error:"This clan's final season snapshot is not verified yet."},409);
    const playerRes=await fetch(base+"/cod_season_player_latest?select=player_tag,player_name,exp_level,donations,donations_received,captured_at&season_key=eq.COD-"+encodeURIComponent(season)+"&clan_tag=eq."+encodeURIComponent(clanTag)+"&captured_at=eq."+encodeURIComponent(freeze.frozen_at)+"&order=donations.desc,player_tag.asc&limit=10",{headers:h});
    if(!playerRes.ok)return json({ok:false,error:"Could not load the final frozen player records."},502);
    const rows=await playerRes.json();
    const players=rows.map(p=>({player_tag:String(p.player_tag||"").toUpperCase(),player_name:p.player_name,exp_level:Number(p.exp_level)||0,donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0,captured_at:p.captured_at})).sort((a,b)=>b.donations-a.donations).slice(0,10);
    const response=json({ok:true,season,clan_name:clan.name||"Clan",clan_tag:clanTag,players,metric_label:"Final donation totals · season completed"});
    try{await caches.default.put(cacheKey,response.clone());}catch{}
    return response;
  }catch{return json({ok:false,error:"Could not retrieve frozen season player records."},502);}
}