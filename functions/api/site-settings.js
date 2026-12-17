// Public social links change rarely; cache at the edge to avoid repeated Supabase reads.
let socialLinksCache={expiresAt:0,value:null};
let socialLinksPending=null;

export async function onRequest({request,env}) {
 const headers={"Cache-Control":"public, max-age=300, s-maxage=900, stale-while-revalidate=1800","Content-Type":"application/json"};
 if(request.method!=="GET")return Response.json({ok:false},{status:405,headers});

 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{
  const edgeHit=await caches.default.match(cacheKey);
  if(edgeHit)return edgeHit;
 }catch{}

 if(socialLinksCache.value&&socialLinksCache.expiresAt>Date.now()){
  const response=Response.json(socialLinksCache.value,{headers});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,links:{}},{headers});

 if(!socialLinksPending){
  socialLinksPending=(async()=>{
   const base=env.SUPABASE_URL.endsWith("/")?env.SUPABASE_URL.slice(0,-1):env.SUPABASE_URL;
   const url=base+"/rest/v1/cod_site_settings?id=eq.1&select=instagram_url,telegram_url,facebook_url";
   const upstream=await fetch(url,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"}});
   if(!upstream.ok)throw new Error("Supabase site settings query failed");
   const rows=await upstream.json(),x=rows[0]||{};
   const value={ok:true,links:{instagram:x.instagram_url||"",telegram:x.telegram_url||"",facebook:x.facebook_url||""}};
   socialLinksCache={value,expiresAt:Date.now()+900000};
   return value;
  })();
 }
 try{
  const value=await socialLinksPending;
  const response=Response.json(value,{headers});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }catch{
  return Response.json({ok:false,links:{}},{status:502,headers});
 }finally{
  socialLinksPending=null;
 }
}
