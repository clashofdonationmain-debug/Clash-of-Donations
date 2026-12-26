// Minus Donation: one row per Leave event; only rows with a recorded join baseline count toward the verified total.
const json=(body,status=200,cache="no-store, no-cache, must-revalidate, max-age=0")=>Response.json(body,{status,headers:{"Cache-Control":cache,"Content-Type":"application/json"}});
const clean=v=>String(v||"").trim().toUpperCase();
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Database service is not configured"},503);
 const tag=clean(new URL(request.url).searchParams.get("tag"));
 if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Valid clan tag is required"},400);
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY;
 const headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
 try{
  // Fetch the approved clan record and donation aggregate concurrently.
  const [clanRes,totalRes]=await Promise.all([
   fetch(base+"/clans?select=tag,name,approved,removed_at&tag=eq."+encodeURIComponent(tag)+"&limit=1",{headers,signal:AbortSignal.timeout(10000)}),
   fetch(base+"/rpc/cod_departed_totals",{
    method:"POST",headers:{...headers,"Content-Type":"application/json"},
    body:JSON.stringify({p_clan_tags:[tag]}),signal:AbortSignal.timeout(10000)
   })
  ]);
  if(!clanRes.ok)return json({ok:false,error:"Could not verify clan"},502);
  const clan=(await clanRes.json())[0];
  if(!clan||!clan.approved||clan.removed_at)return json({ok:false,error:"Clan is not currently approved"},404);
  if(!totalRes.ok)return json({ok:false,error:"Could not load verified Minus Donation total"},502);
  const totals=await totalRes.json();
  const aggregate=Array.isArray(totals)?totals.find(x=>clean(x.clan_tag)===tag):null;

  // PostgREST can cap a response at 1,000 rows. Page through every Leave event.
  const players=[];const pageSize=1000;let start=0;
  for(let pageNo=0;pageNo<100;pageNo++){
   const pageRes=await fetch(base+"/cod_departed_members?select=player_tag,player_name,exp_level,donations_at_leave,donations_at_join,left_at&clan_tag=eq."+encodeURIComponent(tag)+"&order=left_at.desc,player_tag.asc&limit="+pageSize+"&offset="+start,{
    headers:{...headers,"Prefer":"count=exact"},
    signal:AbortSignal.timeout(10000)
   });
   if(!pageRes.ok)return json({ok:false,error:"Could not load complete Leave history"},502);
   const batch=await pageRes.json();
   if(!Array.isArray(batch))return json({ok:false,error:"Invalid Leave history response"},502);
   players.push(...batch);
   if(batch.length<pageSize)break;
   start+=pageSize;
  }
  const leaveEvents=players.map(p=>{
   const hasBaseline=p.donations_at_join!==null&&p.donations_at_join!==undefined;
   const leave=Number(p.donations_at_leave);
   const joined=Number(p.donations_at_join);
   return {
    player_tag:p.player_tag,player_name:p.player_name,exp_level:Number(p.exp_level)||0,
    minus_donated:hasBaseline?Math.max(0,(Number.isFinite(leave)?leave:0)-(Number.isFinite(joined)?joined:0)):null,
    left_at:p.left_at,baseline_verified:hasBaseline
   };
  }).filter(p=>p.player_tag)
   .sort((a,b)=>(Date.parse(b.left_at||"")||0)-(Date.parse(a.left_at||"")||0));
  // Show only players who actually donated during this clan stay.
  const donatedAndLeft=leaveEvents.filter(p=>Number(p.minus_donated)>0)
   .map(p=>({player_name:p.player_name,player_tag:p.player_tag,minus_donated:p.minus_donated,left_at:p.left_at}));
  const unverifiedCount=leaveEvents.filter(p=>!p.baseline_verified).length;
  return json({
   ok:true,clan:{tag:clan.tag,name:clan.name},
   players:donatedAndLeft,
   minus_donated:Number(aggregate?.donated)||0,
   player_count:Number(aggregate?.player_count)||0,
   leave_event_count:leaveEvents.length,
   unverified_count:unverifiedCount
  },200,"private, max-age=20, stale-while-revalidate=60");
 }catch{return json({ok:false,error:"Minus Donation service could not reach database"},502);}
}
