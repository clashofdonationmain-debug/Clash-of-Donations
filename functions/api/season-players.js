// Return verified player totals for a completed COD season or live current-season member baselines.
export async function onRequest({ request, env }) {
  const headers={ "Cache-Control":"no-store, no-cache, must-revalidate, max-age=0", "Content-Type":"application/json" };
  const json=(body,status=200)=>Response.json(body,{status,headers});
  if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Player history service is not configured"},503);
  const url=new URL(request.url),season=String(url.searchParams.get("season")||"").trim().replace(/^COD[-_]/i,""),clanTag=String(url.searchParams.get("clan_tag")||"").toUpperCase();
  if(season==="2026-12")return json({ok:false,error:"December 2026 player history is hidden because its original tracking baselines could not be verified."},410);
  if(!/^\d{4}-\d{2}$/.test(season)||!/^#[0289PYLQGRJCUV]{3,15}$/.test(clanTag))return json({ok:false,error:"A valid COD season and clan tag are required."},400);
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try{
    const [settingsRes,clanRes]=await Promise.all([
      fetch(base+"/cod_site_settings?id=eq.1&select=season_key,season_start_at",{headers:h}),
      fetch(base+"/clans?select=tag,name,tracking_started_at,approved,removed_at&tag=eq."+encodeURIComponent(clanTag)+"&limit=1",{headers:h})
    ]);
    if(!settingsRes.ok||!clanRes.ok)return json({ok:false,error:"Could not load season player settings."},502);
    const [settings,clans]=await Promise.all([settingsRes.json(),clanRes.json()]);
    const setting=settings[0],current=String(setting?.season_key||"").replace(/^COD[-_]/i,""),clan=clans[0];
    if(!clan||clan.approved!==true||clan.removed_at||!clan.tracking_started_at)return json({ok:false,error:"This clan has no active COD tracking history."},404);
    if(current===season){
      const start=setting?.season_start_at;
      if(!start)return json({ok:false,error:"The current season start boundary is not configured."},503);
      const memberRes=await fetch(base+"/cod_current_members?select=player_tag,player_name,exp_level,donations,donations_received,donations_at_join,received_at_join,joined_at,last_seen_at&clan_tag=eq."+encodeURIComponent(clanTag)+"&order=donations.desc&limit=100",{headers:h});
      if(!memberRes.ok)return json({ok:false,error:"Could not load current clan player baselines."},502);
      const members=await memberRes.json();
      const players=members.filter(p=>p.donations_at_join!==null&&p.received_at_join!==null&&p.last_seen_at&&new Date(p.last_seen_at)>=new Date(start))
        .map(p=>({player_tag:String(p.player_tag||"").toUpperCase(),player_name:p.player_name||"Unknown Player",exp_level:Number(p.exp_level)||0,donations:Math.max(0,(Number(p.donations)||0)-(Number(p.donations_at_join)||0)),donations_received:Math.max(0,(Number(p.donations_received)||0)-(Number(p.received_at_join)||0))}))
        .sort((a,b)=>b.donations-a.donations).slice(0,10);
      return json({ok:true,season,clan_name:clan.name||"Clan",clan_tag:clanTag,players,metric_label:"Live current members · donation totals since season start"});
    }
    const freezeRes=await fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag,frozen_at,ok&season_key=eq.COD-"+encodeURIComponent(season)+"&clan_tag=eq."+encodeURIComponent(clanTag)+"&ok=eq.true&limit=1",{headers:h});
    if(!freezeRes.ok)return json({ok:false,error:"Could not verify the completed season snapshot."},502);
    const freezes=await freezeRes.json(),freeze=freezes[0];
    if(!freeze)return json({ok:false,error:"This clan's final season snapshot is not verified yet."},409);
    const playerRes=await fetch(base+"/cod_season_player_latest?select=player_tag,player_name,exp_level,donations,donations_received,captured_at&season_key=eq.COD-"+encodeURIComponent(season)+"&clan_tag=eq."+encodeURIComponent(clanTag)+"&captured_at=eq."+encodeURIComponent(freeze.frozen_at)+"&order=donations.desc,player_tag.asc&limit=10",{headers:h});
    if(!playerRes.ok)return json({ok:false,error:"Could not load the final frozen player records."},502);
    const rows=await playerRes.json();
    const players=rows.map(p=>({player_tag:String(p.player_tag||"").toUpperCase(),player_name:p.player_name,exp_level:Number(p.exp_level)||0,donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0})).sort((a,b)=>b.donations-a.donations).slice(0,10);
    return json({ok:true,season,clan_name:clan.name||"Clan",clan_tag:clanTag,players,metric_label:"Final donation totals · season completed"});
  }catch{return json({ok:false,error:"Could not retrieve season player records."},502);}
}