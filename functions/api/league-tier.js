// Resolve current Ranked League tier metadata from the official Clash of Clans API.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"public, max-age=3600, stale-while-revalidate=86400"}});
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 const id=new URL(request.url).searchParams.get("id")||"";
 if(!/^\d{8,10}$/.test(id))return json({ok:false,error:"Invalid Ranked League tier ID"},400);
 if(!env.COC_API_TOKEN)return json({ok:false,error:"Ranked League API is not configured"},503);
 const key=new Request(new URL(request.url).toString(),{method:"GET"});
 try{const hit=await caches.default.match(key);if(hit)return hit;}catch{}
 try{
  const response=await fetch("https://cocproxy.royaleapi.dev/v1/leaguetiers/"+encodeURIComponent(id),{
   headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"},
   signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)return json({ok:false,error:"Ranked League tier was not found"},response.status===404?404:502);
  const tier=await response.json();
  if(String(tier.id)!==id)return json({ok:false,error:"Ranked League response did not match the requested tier"},502);
  const output=json({ok:true,id:tier.id,name:tier.name,iconUrls:tier.iconUrls||{}});
  try{await caches.default.put(key,output.clone());}catch{}
  return output;
 }catch{return json({ok:false,error:"Could not retrieve Ranked League badge metadata"},502);}
}
