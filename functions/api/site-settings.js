let socialLinksCache={expiresAt:0,value:null};
export async function onRequest({request,env}) {
 const headers={"Cache-Control":"public, max-age=300, s-maxage=900, stale-while-revalidate=1800","Content-Type":"application/json"};
 if(request.method!=="GET")return Response.json({ok:false},{status:405,headers});
 if(socialLinksCache.value&&socialLinksCache.expiresAt>Date.now())return Response.json(socialLinksCache.value,{headers});
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,links:{}},{headers});
 const url=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/cod_site_settings?id=eq.1&select=instagram_url,telegram_url,facebook_url";
 try{
  const r=await fetch(url,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"}});
  if(!r.ok)return Response.json({ok:false,links:{}},{status:502,headers});
  const rows=await r.json(),x=rows[0]||{};
  const value={ok:true,links:{instagram:x.instagram_url||"",telegram:x.telegram_url||"",facebook:x.facebook_url||""}};
  socialLinksCache={value,expiresAt:Date.now()+900000};
  return Response.json(value,{headers});
 }catch{return Response.json({ok:false,links:{}},{status:502,headers});}
}