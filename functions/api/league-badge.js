// Same-origin, edge-cached proxy for official Supercell league badge images.
const TTL=31536000;
export async function onRequest({request}){
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const u=new URL(request.url);
 const raw=u.searchParams.get("url")||"";
 let source;
 try{source=new URL(raw);}catch{return new Response("Invalid league image URL",{status:400});}
 if(source.protocol!=="https:"||source.hostname!=="api-assets.clashofclans.com"||source.port||source.username||source.password||!/^\/leagues\/(72|288)\/[A-Za-z0-9_-]+\.png$/.test(source.pathname)){
  return new Response("Unapproved league image source",{status:400});
 }
 const cacheKey=new Request(u.origin+"/__cod_official_league_cache/"+encodeURIComponent(source.pathname));
 const cache=caches.default;
 try{const hit=await cache.match(cacheKey);if(hit)return hit;}catch{}
 try{
  const upstream=await fetch(source.toString(),{
   headers:{Accept:"image/png,image/*;q=0.9,*/*;q=0.1"},
   cf:{cacheTtl:TTL,cacheEverything:true}
  });
  if(!upstream.ok)return new Response("Official league image unavailable",{status:502});
  const type=(upstream.headers.get("content-type")||"").toLowerCase();
  if(!type.startsWith("image/"))return new Response("Invalid image response",{status:502});
  const response=new Response(upstream.body,{status:200,headers:{
   "Content-Type":type,
   "Cache-Control":"public, max-age=31536000, s-maxage=31536000, immutable",
   "X-Content-Type-Options":"nosniff",
   "Cross-Origin-Resource-Policy":"same-origin"
  }});
  try{await cache.put(cacheKey,response.clone());}catch{}
  return response;
 }catch{return new Response("Could not retrieve official league image",{status:502});}
}
