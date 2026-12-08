// Minus Donation history: only departed players with recorded donations are counted.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"application/json"}});
const clean=v=>String(v||"").trim().toUpperCase();
export async function onRequest({request,env}){
  if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Database service is not configured"},503);
  const tag=clean(new URL(request.url).searchParams.get("tag"));
  if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Valid clan tag is required"},400);
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
  try{
    const clanRes=await fetch(base+"/clans?select=tag,name,approved,removed_at&tag=eq."+encodeURIComponent(tag)+"&limit=1",{headers});
    if(!clanRes.ok)return json({ok:false,error:"Could not verify clan"},502);
    const clan=(await clanRes.json())[0];
    if(!clan||!clan.approved||clan.removed_at)return json({ok:false,error:"Clan is not currently approved"},404);
    const res=await fetch(base+"/cod_departed_members?select=player_tag,player_name,exp_level,donations_at_leave,received_at_leave,left_at&clan_tag=eq."+encodeURIComponent(tag)+"&donations_at_leave=gt.0&order=left_at.desc&limit=10000",{headers});
    if(!res.ok)return json({ok:false,error:"Could not load Minus Donation history"},502);
    const rows=await res.json();
    const players=rows.map(p=>({
      player_tag:p.player_tag,
      player_name:p.player_name,
      exp_level:Number(p.exp_level)||0,
      minus_donated:Math.max(0,Number(p.donations_at_leave)||0),
      minus_received:Math.max(0,Number(p.received_at_leave)||0),
      left_at:p.left_at
    }));
    return json({
      ok:true,
      clan:{tag:clan.tag,name:clan.name},
      players,
      minus_donated:players.reduce((n,p)=>n+p.minus_donated,0),
      minus_received:players.reduce((n,p)=>n+p.minus_received,0),
      player_count:players.length
    });
  }catch{return json({ok:false,error:"Minus Donation service could not reach database"},502);}
}
