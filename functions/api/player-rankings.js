// Real player rankings from recent official player snapshots for approved clans.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "public, max-age=5, s-maxage=15, stale-while-revalidate=30" };
  if (request.method !== "GET") return Response.json({ok:false,error:"Method not allowed"},{status:405,headers});
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ok:false,error:"Player service is not configured"},{status:503,headers});
  const base=env.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1";
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try {
    const clansRes=await fetch(base+"/clans?select=tag,name,badge_url,approved,tracking_started_at,removed_at&approved=eq.true&removed_at=is.null",{headers:h,cache:"no-store"});
    if(!clansRes.ok)return Response.json({ok:false,error:"Could not load approved clan records."},{status:502,headers});
    const clans=(await clansRes.json()).filter(c=>c.tag&&c.tracking_started_at);
    const cutoff=new Date(Date.now()-15*60*1000).toISOString();
    const pages=await Promise.all(clans.map(async clan=>{
      const start=new Date(Math.max(Date.parse(cutoff),Date.parse(clan.tracking_started_at))).toISOString();
      const url=base+"/player_snapshots?select=clan_tag,player_tag,player_name,exp_level,town_hall_level,donations,donations_received,captured_at"
        +"&clan_tag=eq."+encodeURIComponent(clan.tag)
        +"&captured_at=gte."+encodeURIComponent(start)
        +"&order=captured_at.desc&limit=1000";
      const res=await fetch(url,{headers:h,cache:"no-store"});
      if(!res.ok)throw new Error("Could not load recent player snapshots for "+clan.tag);
      return {clan,players:await res.json()};
    }));
    const latest=new Map();
    for(const {clan,players} of pages){
      for(const p of players){
        const tag=String(p.player_tag||"").toUpperCase();
        if(!tag||latest.has(tag))continue;
        latest.set(tag,{
          player_tag:tag,player_name:p.player_name,exp_level:Number(p.exp_level)||0,
          town_hall_level:p.town_hall_level===null||p.town_hall_level===undefined||!Number.isInteger(Number(p.town_hall_level))||Number(p.town_hall_level)<1||Number(p.town_hall_level)>19?null:Number(p.town_hall_level),
          donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0,
          clan_tag:p.clan_tag,clan_name:clan.name,clan_badge_url:clan.badge_url||null,captured_at:p.captured_at
        });
      }
    }
    const rows=[...latest.values()];
    const updatedAt=rows.reduce((latestTime,row)=>!latestTime||new Date(row.captured_at)>new Date(latestTime)?row.captured_at:latestTime,null);
    return Response.json({ok:true,player_count:rows.length,top_donations:[...rows].sort((a,b)=>b.donations-a.donations).slice(0,200),highest_levels:[...rows].sort((a,b)=>b.exp_level-a.exp_level||b.donations-a.donations).slice(0,200),updated_at:updatedAt},{headers});
  } catch (error) {
    return Response.json({ok:false,error:error?.message||"Player service could not reach Supabase."},{status:502,headers});
  }
}