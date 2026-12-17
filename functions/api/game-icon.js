// Same-origin image proxy for ClashKing's public Clash of Clans artwork.
// Only fixed asset categories and normalized names are accepted.
const headers={"Cache-Control":"public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"};
const allowed=new Set(["heroes","troops","spells","equipment"]);
function slugify(value){return String(value||"").toLowerCase().replace(/[’']/g,"").replace(/[.?\\"]/g,"").trim().replace(/\\s+/g,"_").replace(/[^a-z0-9_]/g,"").slice(0,80);}
export async function onRequest({request}){
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const u=new URL(request.url),type=u.searchParams.get("type"),name=slugify(u.searchParams.get("name"));
 if(!allowed.has(type)||!name)return new Response("Not found",{status:404});
 const paths=type==="spells"?[`spells/${name}.webp`,`spells/${name}/icon.webp`]:[`${type}/${name}/icon.webp`];
 for(const path of paths){
  try{
   const upstream=await fetch("https://assets.clashk.ing/"+path,{headers:{Accept:"image/avif,image/webp,image/*,*/*;q=0.8"},cf:{cacheTtl:604800,cacheEverything:true}});
   if(upstream.ok&&(/^image\\//i.test(upstream.headers.get("content-type")||"")||path.endsWith(".webp"))){
    const outHeaders=new Headers(headers);outHeaders.set("Content-Type",upstream.headers.get("content-type")||"image/webp");
    return new Response(upstream.body,{status:200,headers:outHeaders});
   }
  }catch{}
 }
 return new Response("Image not found",{status:404,headers:{"Cache-Control":"public, max-age=300"}});
}