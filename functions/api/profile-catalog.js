// Dynamic profile catalog: profile lookups remain read-only; equipment metadata is refreshed from the maintained game-data feed.
const headers={"Content-Type":"application/json","Cache-Control":"public, max-age=3600, stale-while-revalidate=86400"};
const json=(body,status=200)=>Response.json(body,{status,headers});
const permanentEquipment=(items)=>{
 const seen=new Set();
 return (Array.isArray(items)?items:[]).filter(item=>{
  const name=String(item?.name||"").trim(),key=name.toLowerCase();
  if(!name||seen.has(key)||item?.is_seasonal===true||item?.is_temporary===true||item?.temporary===true||item?.availability==="seasonal"||item?.availability==="temporary")return false;
  seen.add(key);return true;
 }).map(item=>({name:String(item.name).trim(),village:"home",maxLevel:Array.isArray(item.levels)?item.levels.length:Number(item.maxLevel)||0,asset:"/api/game-icon?type=equipment&name="+encodeURIComponent(String(item.name).trim())})).filter(item=>item.maxLevel>0);
};
export async function onRequest({request}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}catch{}
 const fallbackUrl=new URL("/profile-catalog.json",request.url);
 try{
  const baseResponse=await fetch(fallbackUrl,{headers:{Accept:"application/json"}});
  if(!baseResponse.ok)throw new Error("Base catalog unavailable");
  const base=await baseResponse.json();
  const upstream=await fetch("https://raw.githubusercontent.com/ClashKingInc/ClashKingAssets/main/assets/static_data/equipment.json",{headers:{Accept:"application/json"},cf:{cacheTtl:3600,cacheEverything:true}});
  if(!upstream.ok)throw new Error("Equipment feed unavailable");
  const source=await upstream.json(),items=permanentEquipment(source?.items);
  if(!items.length)throw new Error("Equipment feed was empty");
  const merged=new Map((base.categories?.equipment||[]).map(item=>[String(item.name).toLowerCase(),item]));
  for(const item of items)merged.set(item.name.toLowerCase(),{...merged.get(item.name.toLowerCase()),...item});
  const response=json({...base,categories:{...base.categories,equipment:[...merged.values()]}});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }catch{
  const fallback=await fetch(fallbackUrl,{headers:{Accept:"application/json"}});
  if(fallback.ok){const response=json(await fallback.json());try{await caches.default.put(cacheKey,response.clone());}catch{}return response;}
  return json({ok:false,error:"Profile catalog could not be loaded."},502);
 }
}