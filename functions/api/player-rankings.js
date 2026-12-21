// Player rankings are computed in one Supabase RPC call. This avoids Cloudflare's
// per-invocation subrequest ceiling when COD tracks many approved clans.
const headers={"Cache-Control":"public, max-age=0, s-maxage=90, stale-while-revalidate=30"};
export async function onRequest({request,env}){
 if(request.method!=="GET")return Response.json({ok:false,error:"Method not allowed"},{status:405,headers});
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,error:"Player service is not configured"},{status:503,headers});
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}catch{}
 const base=env.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1";
 const key=env.SUPABASE_SERVICE_ROLE_KEY;
 try{
  const response=await fetch(base+"/rpc/cod_player_rankings",{
   method:"POST",
   headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Accept:"application/json"},
   body:JSON.stringify({p_now:new Date().toISOString()}),
   cache:"no-store",signal:AbortSignal.timeout(10000)
  });
  if(!response.ok){
   const detail=(await response.text()).slice(0,500);
   return Response.json({ok:false,error:"Player ranking database calculation failed.",detail},{status:502,headers});
  }
  const raw=await response.json();
  // PostgREST normally returns the JSONB value directly. Also accept the
  // scalar-function wrapper shape so a transport/schema wrapper cannot turn
  // a populated ranking response into an empty list.
  const result=Array.isArray(raw)
   ? (raw[0]?.cod_player_rankings||raw[0]?.result||raw[0]||{})
   : (raw?.cod_player_rankings||raw?.result||raw||{});
  const rows=Array.isArray(result?.players)?result.players:[];
  if(!rows.length && Number(result?.player_count)>0){
   return Response.json({ok:false,error:"Player ranking response was incomplete. Please retry shortly."},{status:502,headers});
  }
  const dailySort=field=>[...rows].sort((a,b)=>{
   const av=a[field],bv=b[field];
   if(av===null||av===undefined)return bv===null||bv===undefined?0:1;
   if(bv===null||bv===undefined)return -1;
   return (Number(bv)||0)-(Number(av)||0);
  });
  const byTotal=field=>[...rows].sort((a,b)=>(Number(b[field])||0)-(Number(a[field])||0));
  const payload={
   ok:true,
   player_count:Number(result.player_count)||rows.length,
   top_donations:byTotal("donations").slice(0,200),
   top_received:byTotal("donations_received").slice(0,200),
   daily_donations:dailySort("daily_donated").slice(0,200),
   daily_received:dailySort("daily_received").slice(0,200),
   highest_levels:[...rows].sort((a,b)=>(Number(b.exp_level)||0)-(Number(a.exp_level)||0)||(Number(b.donations)||0)-(Number(a.donations)||0)).slice(0,200),
   updated_at:result.updated_at||null,
   periods:{daily_reset:result.daily_reset||"10:30 AM",timezone:result.timezone||"Asia/Kolkata"}
  };
  const output=Response.json(payload,{headers});
  // Cache the successful aggregate at the Cloudflare edge. The lookup above
  // was already present, but without this write every request reran the RPC.
  try{await caches.default.put(cacheKey,output.clone());}catch{}
  return output;
 }catch(error){
  return Response.json({ok:false,error:error?.message||"Player service could not reach Supabase."},{status:502,headers});
 }
}