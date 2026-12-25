// Minus Donation history: only verified donations earned during each clan membership are counted.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"public, max-age=30, stale-while-revalidate=15","Content-Type":"application/json"}});
const clean=v=>String(v||"").trim().toUpperCase();
export async function onRequest({request,env}){
  if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Database service is not configured"},503);
  const tag=clean(new URL(request.url).searchParams.get("tag"));
  if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Valid clan tag is required"},400);
  const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
  try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}catch{}
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
  try{
    const clanRes=await fetch(base+"/clans?select=tag,name,approved,removed_at&tag=eq."+encodeURIComponent(tag)+"&limit=1",{headers});
    if(!clanRes.ok)return json({ok:false,error:"Could not verify clan"},502);
    const clan=(await clanRes.json())[0];
    if(!clan||!clan.approved||clan.removed_at)return json({ok:false,error:"Clan is not currently approved"},404);
    const res=await fetch(base+"/cod_departed_members?select=player_tag,player_name,exp_level,donations_at_leave,donations_at_join,left_at&clan_tag=eq."+encodeURIComponent(tag)+"&order=left_at.desc&limit=10000",{headers});
    if(!res.ok)return json({ok:false,error:"Could not load Minus Donation history"},502);
    const rows=await res.json();
    // Count only donations earned after the player joined this clan. Each rejoin is a new session.
    // Older ledger rows have no join baseline, so they are intentionally not guessed.
    const byPlayer=new Map();
    for(const p of rows){
      const playerTag=clean(p.player_tag);
      const leaveDonations=Math.max(0,Number(p.donations_at_leave)||0);
      const joinDonations=p.donations_at_join===null||p.donations_at_join===undefined
        ? leaveDonations
        : Math.max(0,Number(p.donations_at_join)||0);
      const sessionMinus=Math.max(0,leaveDonations-joinDonations);
      if(!playerTag||sessionMinus<=0)continue;
      const current=byPlayer.get(playerTag)||{player_tag:p.player_tag,player_name:p.player_name,exp_level:Number(p.exp_level)||0,minus_donated:0,left_at:p.left_at};
      current.minus_donated+=sessionMinus;
      if(!current.left_at||new Date(p.left_at)>new Date(current.left_at)){current.left_at=p.left_at;current.player_name=p.player_name;current.exp_level=Number(p.exp_level)||current.exp_level;}
      byPlayer.set(playerTag,current);
    }
    const players=[...byPlayer.values()].sort((a,b)=>b.minus_donated-a.minus_donated);
    const response=json({
      ok:true,
      clan:{tag:clan.tag,name:clan.name},
      players,
      minus_donated:players.reduce((n,p)=>n+p.minus_donated,0),
      player_count:players.length
    });
    try{await caches.default.put(cacheKey,response.clone());}catch{}
    return response;
  }catch{return json({ok:false,error:"Minus Donation service could not reach database"},502);}
}
