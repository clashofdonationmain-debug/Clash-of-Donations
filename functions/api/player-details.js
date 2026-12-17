// Public profile lookup restricted to players currently tracked by approved COD clans.
const headers={"Cache-Control":"public, max-age=0, s-maxage=300, stale-while-revalidate=60","Content-Type":"application/json"};
const json=(body,status=200)=>Response.json(body,{status,headers});
const clean=value=>String(value||"").trim().toUpperCase();
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 const tag=clean(new URL(request.url).searchParams.get("tag"));
 if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Enter a valid Player Tag including #."},400);
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Player service is not configured."},503);
 if(!env.COC_API_TOKEN)return json({ok:false,error:"Player profile API is not configured. Please contact the COD administrator."},503);
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}catch{}
 const base=env.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1";
 const key=env.SUPABASE_SERVICE_ROLE_KEY;
 try{
  const memberUrl=base+"/cod_current_members?select=player_tag,clans!inner(tag)&player_tag=eq."+encodeURIComponent(tag)+"&last_seen_at=gte."+encodeURIComponent(new Date(Date.now()-15*60*1000).toISOString())+"&clans.approved=eq.true&clans.removed_at=is.null&limit=1";
  const memberRes=await fetch(memberUrl,{headers:{apikey:key,Authorization:"Bearer "+key,Accept:"application/json"},cache:"no-store"});
  if(!memberRes.ok)return json({ok:false,error:"Could not verify whether this player is currently listed on COD."},503);
  const members=await memberRes.json();
  if(!Array.isArray(members)||!members.length)return json({ok:false,error:"This player is not currently listed in COD's approved clan rankings."},404);
  const response=await fetch("https://cocproxy.royaleapi.dev/v1/players/"+encodeURIComponent(tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  if(response.status===404)return json({ok:false,error:"Player Tag was not found. Check the tag and try again."},404);
  if(response.status===403)return json({ok:false,error:"The official player API denied this request. Please contact the COD administrator."},502);
  if(response.status===429)return json({ok:false,error:"Player profile service is busy. Please try again shortly."},429);
  if(!response.ok)return json({ok:false,error:"Could not retrieve the official player profile right now."},502);
  const player=await response.json();
  if(clean(player.tag)!==tag)return json({ok:false,error:"The API returned a different Player Tag. Please retry."},502);
  const output=json({ok:true,player});
  try{await caches.default.put(cacheKey,output.clone());}catch{}
  return output;
 }catch{return json({ok:false,error:"Player profile service could not be reached. Please try again shortly."},502);}
}