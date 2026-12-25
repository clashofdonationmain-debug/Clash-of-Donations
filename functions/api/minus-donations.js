// Minus Donation panel: sum each departed player's donations earned during this clan membership, across all leave sessions.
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
    const res=await fetch(base+"/cod_departed_members?select=player_tag,player_name,exp_level,donations_at_leave,donations_at_join,left_at&clan_tag=eq."+encodeURIComponent(tag)+"&order=left_at.desc&limit=10000",{headers});
    if(!res.ok)return json({ok:false,error:"Could not load Minus Donation history"},502);
    const rows=await res.json();
    // Keep each Leave event as its own row. Rejoining never merges or erases a prior Leave.
    const players=rows.map(p=>{
      const leaveDonations=Math.max(0,Number(p.donations_at_leave)||0);
      const joinDonations=Math.max(0,Number(p.donations_at_join)||0);
      return {
        player_tag:p.player_tag,
        player_name:p.player_name,
        exp_level:Number(p.exp_level)||0,
        minus_donated:Math.max(0,leaveDonations-joinDonations),
        left_at:p.left_at
      };
    }).filter(p=>p.player_tag&&p.minus_donated>0)
      .sort((a,b)=>new Date(b.left_at||0).getTime()-new Date(a.left_at||0).getTime());
    const response=json({
      ok:true,
      clan:{tag:clan.tag,name:clan.name},
      players,
      minus_donated:players.reduce((n,p)=>n+p.minus_donated,0),
      player_count:players.length
    });
    return response;
  }catch{return json({ok:false,error:"Minus Donation service could not reach database"},502);}
}
