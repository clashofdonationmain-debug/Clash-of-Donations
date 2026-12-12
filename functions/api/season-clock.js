let seasonClockCache={expiresAt:0,value:null};
export async function onRequest({env}) {
 const headers={"Cache-Control":"public, max-age=60, s-maxage=300, stale-while-revalidate=600","Content-Type":"application/json"};
 if(seasonClockCache.value&&seasonClockCache.expiresAt>Date.now())return Response.json(seasonClockCache.value,{headers});
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,error:"Season clock is not configured."},{status:503,headers});
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/cod_site_settings?id=eq.1&select=season_start_at,season_end_at,season_key";
 try{
  const r=await fetch(base,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"}});
  if(!r.ok)return Response.json({ok:false,error:"Could not load season clock."},{status:502,headers});
  const rows=await r.json(),s=rows[0]||{};
  let endAt=s.season_end_at||null;
  if(!endAt){
   const now=Date.now(),d=new Date(now);
   let y=d.getUTCFullYear(),m=d.getUTCMonth(),next=Date.UTC(y,m,28,5,0,0);
   if(next<=now)next=Date.UTC(y,m+1,28,5,0,0);
   endAt=new Date(next).toISOString();
  }
  const value={ok:true,season_start_at:s.season_start_at||null,season_end_at:endAt,season_key:s.season_key||"COD",reset_rule:"Monthly on the 28th at 10:30 Asia/Kolkata"};
  seasonClockCache={value,expiresAt:Date.now()+300000};
  return Response.json(value,{headers});
 }catch{return Response.json({ok:false,error:"Season clock unavailable."},{status:502,headers});}
}