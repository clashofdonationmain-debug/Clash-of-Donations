export async function onRequest({env}) {
 const headers={"Cache-Control":"no-store","Content-Type":"application/json"};
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,error:"Season clock is not configured."},{status:503,headers});
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/cod_site_settings?id=eq.1&select=season_start_at,season_end_at,season_key";
 try{
  const r=await fetch(base,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"}});
  if(!r.ok)return Response.json({ok:false,error:"Could not load season clock."},{status:502,headers});
  const rows=await r.json(),s=rows[0]||{};
  return Response.json({ok:true,season_start_at:s.season_start_at||null,season_end_at:s.season_end_at||null,season_key:s.season_key||"COD"},{headers});
 }catch{return Response.json({ok:false,error:"Season clock unavailable."},{status:502,headers});}
}