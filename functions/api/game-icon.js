// Same-origin, persistent edge-cached proxy for the public Clash of Clans artwork.
const allowed=new Set(["heroes","troops","spells","equipment"]);
const TTL=31536000;
function slugify(value){return String(value||"").toLowerCase().replace(/[’']/g,"").replace(/[.?\\"]/g,"").trim().replace(/\s+/g,"_").replace(/[^a-z0-9_]/g,"").slice(0,80);}
export async function onRequest({request}){
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const u=new URL(request.url),type=u.searchParams.get("type"),name=slugify(u.searchParams.get("name"));
 if(!allowed.has(type)||!name)return new Response("Not found",{status:404});
 const cacheKey=new Request(u.origin+"/__cod_asset_cache/"+type+"/"+name+".webp");
 const cache=caches.default;
 try{const hit=await cache.match(cacheKey);if(hit)return hit;}catch{}
 const path=type==="equipment"?"equipment/"+name+".webp":type==="spells"?"spells/"+name+".webp":type+"/"+name+"/icon.webp";
 try{
  const upstream=await fetch("https://assets.clashk.ing/"+path,{headers:{Accept:"image/webp,image/*;q=0.9,*/*;q=0.5"},cf:{cacheTtl:TTL,cacheEverything:true}});
  if(upstream.ok&&(upstream.headers.get("content-type")||"").toLowerCase().startsWith("image/")){
   const response=new Response(upstream.body,{headers:{"Content-Type":upstream.headers.get("content-type")||"image/webp","Cache-Control":"public, max-age=31536000, s-maxage=31536000, immutable","X-Content-Type-Options":"nosniff"}});
   try{await cache.put(cacheKey,response.clone());}catch{}
   return response;
  }
 }catch{}
 return new Response("Image not found",{status:404,headers:{"Cache-Control":"public, max-age=300"}});
}