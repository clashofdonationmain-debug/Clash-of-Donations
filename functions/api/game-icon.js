// Same-origin, persistent edge-cached proxy for the public Clash of Clans icon set.
const allowed=new Set(["heroes","troops","spells","equipment"]);
const cacheHeaders={"Cache-Control":"public, max-age=31536000, s-maxage=31536000, immutable"};
function slugify(value){
 return String(value||"").toLowerCase()
  .replace(/[’']/g,"")
  .replace(/[.?\\"]/g,"")
  .trim()
  .replace(/\s+/g,"_")
  .replace(/[^a-z0-9_]/g,"")
  .slice(0,80);
}
export async function onRequest({request}){
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const url=new URL(request.url);
 const type=url.searchParams.get("type");
 const name=slugify(url.searchParams.get("name"));
 if(!allowed.has(type)||!name)return new Response("Not found",{status:404});
 const cacheKey=new Request(url.origin+"/__cod_game_asset_cache/"+type+"/"+name+".webp");
 const cache=caches.default;
 try{const cached=await cache.match(cacheKey);if(cached)return cached;}catch{}
 const paths=type==="spells"?[`spells/${name}.webp`]:[`${type}/${name}/icon.webp`];
 for(const path of paths){
  try{
   const upstream=await fetch("https://assets.clashk.ing/"+path,{
    headers:{Accept:"image/webp,image/*;q=0.9,*/*;q=0.5"},
    cf:{cacheTtl:31536000,cacheEverything:true}
   });
   if(!upstream.ok)continue;
   const contentType=upstream.headers.get("content-type")||"";
   if(!contentType.toLowerCase().startsWith("image/"))continue;
   const response=new Response(upstream.body,{status:200,headers:{
    "Content-Type":contentType,
    "Cache-Control":cacheHeaders["Cache-Control"],
    "X-Content-Type-Options":"nosniff"
   }});
   try{await cache.put(cacheKey,response.clone());}catch{}
   return response;
  }catch{}
 }
 return new Response("Image not found",{status:404,headers:{"Cache-Control":"public, max-age=300"}});
}