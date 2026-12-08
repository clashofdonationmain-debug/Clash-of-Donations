// Return the highest recorded player donation counters for a clan in a COD month.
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
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try{
    const clanRes=await fetch(base+"/clans?select=tag,name,tracking_started_at,approved,removed_at&tag=eq."+encodeURIComponent(clanTag),{headers:h});
    if(!clanRes.ok)return Response.json({ok:false,error:"Could not load clan details."},{status:502,headers});
    const clans=await clanRes.json();
    const clan=clans[0];
    if(!clan||!clan.approved||clan.removed_at||!clan.tracking_started_at)return Response.json({ok:false,error:"This clan is not currently tracked."},{status:404,headers});
    const start=new Date(clan.tracking_started_at)>new Date(from)?clan.tracking_started_at:from;
    const latest=new Map();
    const pageSize=1000;
    for(let offset=0;offset<10000;offset+=pageSize){
      const query="/player_snapshots?select=player_tag,player_name,exp_level,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(clanTag)+"&captured_at=gte."+encodeURIComponent(start)+"&captured_at=lt."+encodeURIComponent(to)+"&order=captured_at.desc&limit="+pageSize+"&offset="+offset;
      const res=await fetch(base+query,{headers:h});
      if(!res.ok)return Response.json({ok:false,error:"Could not load player snapshots."},{status:502,headers});
      const page=await res.json();
      for(const p of page){const tag=String(p.player_tag||"").toUpperCase();if(tag&&!latest.has(tag))latest.set(tag,{player_tag:tag,player_name:p.player_name,exp_level:Number(p.exp_level)||0,donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0,captured_at:p.captured_at});}
      if(page.length<pageSize)break;
    }
    const players=[...latest.values()].sort((a,b)=>b.donations-a.donations).slice(0,10);
    return Response.json({ok:true,season,clan_name:clan.name||"Clan",clan_tag:clanTag,players,metric_label:"Donation counter at the latest recorded snapshot in this COD month"},{headers});
  }catch{return Response.json({ok:false,error:"Could not retrieve player history."},{status:502,headers});}
}