// Server-side proxy for the official current Ranked League tier badge.
// Resolves the tier from the Clash of Clans API, then streams its official image.
export async function onRequest({request,env}){
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const id=new URL(request.url).searchParams.get("id")||"";
 if(!/^\d{1,12}$/.test(id))return new Response("Invalid league tier",{status:400});
 if(!env.COC_API_TOKEN)return new Response("CoC API is not configured",{status:503});
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const hit=await caches.default.match(cacheKey);if(hit)return hit;}catch{}
 try{
  const tierResponse=await fetch("https://cocproxy.royaleapi.dev/v1/leaguetiers/"+encodeURIComponent(id),{
   headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"},
   signal:AbortSignal.timeout(10000)
  });
  if(!tierResponse.ok)return new Response("League tier lookup failed",{status:502});
  const tier=await tierResponse.json();
  const icons=tier.iconUrls||{};
  const imageUrl=[icons.large,icons.medium,icons.small,icons.tiny].find(value=>{
   try{const u=new URL(value);return u.protocol==="https:"&&u.hostname==="api-assets.clashofclans.com";}catch{return false;}
  });
  if(!imageUrl)return new Response("Official league image URL missing",{status:404});
  const imageResponse=await fetch(imageUrl,{signal:AbortSignal.timeout(10000)});
  if(!imageResponse.ok)return new Response("Official league image unavailable",{status:502});
  const type=imageResponse.headers.get("content-type")||"image/png";
  if(!type.startsWith("image/"))return new Response("Invalid image response",{status:502});
  const output=new Response(imageResponse.body,{status:200,headers:{
   "Content-Type":type,
   "Cache-Control":"public, max-age=86400, stale-while-revalidate=604800",
   "X-Content-Type-Options":"nosniff"
  }});
  try{await caches.default.put(cacheKey,output.clone());}catch{}
  return output;
 }catch{return new Response("Could not retrieve official league badge",{status:502});}
}
