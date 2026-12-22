let seasonClockCache={expiresAt:0,value:null};
function scheduledSeason(now=Date.now()){
 const d=new Date(now);
 let y=d.getUTCFullYear(),m=d.getUTCMonth();
 let end=Date.UTC(y,m,28,5,0,0);
 if(end<=now){m++;if(m>11){m=0;y++;}end=Date.UTC(y,m,28,5,0,0);}
 const istParts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit"}).formatToParts(d);
 const parts=Object.fromEntries(istParts.map(x=>[x.type,x.value]));
 return {season_key:"COD-"+parts.year+"-"+parts.month,season_end_at:new Date(end).toISOString()};
}
export async function onRequest({request,env}) {
 const headers={"Cache-Control":"public, max-age=60, stale-while-revalidate=120","Content-Type":"application/json"};
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const edgeHit=await caches.default.match(cacheKey);if(edgeHit)return edgeHit;}catch{}
 if(seasonClockCache.value&&seasonClockCache.expiresAt>Date.now())return Response.json(seasonClockCache.value,{headers});
 const fallback=scheduledSeason();
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY){
  const value={ok:true,...fallback,reset_rule:"Monthly on the 28th at 10:30 Asia/Kolkata",source:"scheduled-fallback"};
  const response=Response.json(value,{headers});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/cod_site_settings?id=eq.1&select=season_start_at,season_end_at,season_key";
 try{
  const r=await fetch(base,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"},signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw new Error("Season settings request failed");
  const rows=await r.json(),s=rows[0]||{};
  const value={ok:true,season_start_at:s.season_start_at||null,season_end_at:s.season_end_at||fallback.season_end_at,season_key:s.season_key||fallback.season_key,reset_rule:"Monthly on the 28th at 10:30 Asia/Kolkata",source:"database"};
  seasonClockCache={value,expiresAt:Date.now()+60000};
  const response=Response.json(value,{headers});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }catch{
  const value={ok:true,...fallback,reset_rule:"Monthly on the 28th at 10:30 Asia/Kolkata",source:"scheduled-fallback"};
  seasonClockCache={value,expiresAt:Date.now()+30000};
  const response=Response.json(value,{headers});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }
}