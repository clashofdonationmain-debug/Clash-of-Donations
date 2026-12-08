// Return the latest recorded player counters for a clan within a COD month.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=5, s-maxage=15, stale-while-revalidate=30" };
  if (request.method !== "GET") return Response.json({ok:false,error:"Method not allowed"},{status:405,headers});
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ok:false,error:"Player history service is not configured"},{status:503,headers});
  const url=new URL(request.url);
  const season=String(url.searchParams.get("season")||"").trim().replace(/^COD[-_]/i,"");
  const clanTag=String(url.searchParams.get("clan_tag")||"").toUpperCase();
  if(!/^\d{4}-\d{2}$/.test(season)||!/^#[A-Z0-9]+$/.test(clanTag)) return Response.json({ok:false,error:"A valid COD month and clan tag are required."},{status:400,headers});
  const [year,month]=season.split("-").map(Number);
  if(month<1||month>12)return Response.json({ok:false,error:"Invalid COD month."},{status:400,headers});
  const from=new Date(Date.UTC(year,month-1,1)).toISOString();
  const to=new Date(Date.UTC(year,month,1)).toISOString();
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json","Content-Type":"application/json"};
  try{
    const clanRes=await fetch(base+"/clans?select=tag,name,tracking_started_at,approved,removed_at&tag=eq."+encodeURIComponent(clanTag),{headers:h});
    if(!clanRes.ok)return Response.json({ok:false,error:"Could not load clan details."},{status:502,headers});
    const clan=(await clanRes.json())[0];
    if(!clan||!clan.approved||clan.removed_at||!clan.tracking_started_at)return Response.json({ok:false,error:"This clan is not currently tracked."},{status:404,headers});
    const start=new Date(clan.tracking_started_at)>new Date(from)?clan.tracking_started_at:from;
    const rpc=await fetch(base+"/rpc/cod_season_player_latest",{
      method:"POST",headers:h,
      body:JSON.stringify({p_clan_tag:clanTag,p_start:start,p_end:to})
    });
    if(!rpc.ok)return Response.json({ok:false,error:"Could not load season player snapshots. Database migration may not be applied yet."},{status:502,headers});
    const rows=await rpc.json();
    const players=rows.map(p=>({player_tag:String(p.player_tag||"").toUpperCase(),player_name:p.player_name,exp_level:Number(p.exp_level)||0,donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0,captured_at:p.captured_at})).sort((a,b)=>b.donations-a.donations).slice(0,10);
    return Response.json({ok:true,season,clan_name:clan.name||"Clan",clan_tag:clanTag,players,metric_label:"Donation counter at the latest recorded snapshot in this COD month"},{headers});
  }catch{return Response.json({ok:false,error:"Could not retrieve player history."},{status:502,headers});}
}