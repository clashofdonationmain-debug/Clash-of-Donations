// Verified player rankings and daily donation deltas from official snapshot history.
const headers={"Cache-Control":"public, max-age=5, s-maxage=15, stale-while-revalidate=30"};
const clean=v=>String(v||"").trim().toUpperCase();
const parts=d=>{const out={};for(const p of new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d))if(p.type!=="literal")out[p.type]=Number(p.value);return out;};
const localTime=(p,h,m)=>new Date(Date.UTC(p.year,p.month-1,p.day,h,m)-330*60000);
const latestByPlayer=rows=>{const map=new Map();for(const row of rows){const tag=clean(row.player_tag),old=map.get(tag);if(tag&&(!old||new Date(row.captured_at)>new Date(old.captured_at)))map.set(tag,row);}return map;};
const firstByPlayer=rows=>{const map=new Map();for(const row of rows){const tag=clean(row.player_tag),old=map.get(tag);if(tag&&(!old||new Date(row.captured_at)<new Date(old.captured_at)))map.set(tag,row);}return map;};
const delta=(current,baseline,field,start,firstAfter,now)=>{if(!current||!baseline)return null;const at=new Date(current.captured_at),bt=new Date(baseline.captured_at),st=new Date(start);if(!Number.isFinite(+at)||!Number.isFinite(+bt)||at>now||now-at>15*60000||at<=bt)return null;if(firstAfter){if(bt<st||bt-st>15*60000)return null;}else if(bt>st||st-bt>15*60000)return null;const a=Number(current[field]),b=Number(baseline[field]);return Number.isFinite(a)&&Number.isFinite(b)&&a>=b?a-b:null;};
export async function onRequest({request,env}){
 if(request.method!=="GET")return Response.json({ok:false,error:"Method not allowed"},{status:405,headers});
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return Response.json({ok:false,error:"Player service is not configured"},{status:503,headers});
 const base=env.SUPABASE_URL.replace(/\\/+$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY,h={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
 const get=path=>fetch(base+path,{headers:h,cache:"no-store"}),now=new Date(),cutoff=new Date(now.getTime()-15*60000).toISOString();
 try{
  const cr=await get("/clans?select=tag,name,badge_url,tracking_started_at&approved=eq.true&removed_at=is.null&tracking_started_at=not.is.null");
  if(!cr.ok)return Response.json({ok:false,error:"Could not load approved clan records."},{status:502,headers});
  const clans=await cr.json();
  const groups=await Promise.all(clans.filter(c=>c.tag&&c.tracking_started_at).map(async clan=>{
   const started=new Date(clan.tracking_started_at),today=parts(now),resetToday=localTime(today,10,30),daily=now>=resetToday?resetToday:new Date(resetToday.getTime()-86400000),firstAfterStart=started>daily,periodStart=firstAfterStart?started:daily;
   const enc=d=>encodeURIComponent(d.toISOString()),tag=encodeURIComponent(clan.tag);
   const [currentRes,beforeRes,afterRes]=await Promise.all([
    get("/player_snapshots?select=clan_tag,player_tag,player_name,exp_level,town_hall_level,donations,donations_received,captured_at&clan_tag=eq."+tag+"&captured_at=gte."+encodeURIComponent(cutoff)+"&order=captured_at.desc&limit=1000"),
    get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+tag+"&captured_at=lte."+enc(periodStart)+"&order=captured_at.desc&limit=1000"),
    get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+tag+"&captured_at=gt."+enc(periodStart)+"&order=captured_at.asc&limit=1000")
   ]);
   if(!currentRes.ok||!beforeRes.ok||!afterRes.ok)throw new Error("Could not load verified player snapshots for "+clan.tag);
   const current=latestByPlayer(await currentRes.json()),before=latestByPlayer((await beforeRes.json()).filter(r=>new Date(r.captured_at)>=started)),after=firstByPlayer((await afterRes.json()).filter(r=>new Date(r.captured_at)>=started));
   return [...current.entries()].map(([playerTag,row])=>{
    const first=firstAfterStart||!before.has(playerTag),baseline=first?after.get(playerTag):before.get(playerTag);
    return {player_tag:playerTag,player_name:row.player_name,exp_level:Number(row.exp_level)||0,town_hall_level:row.town_hall_level===null||row.town_hall_level===undefined||!Number.isInteger(Number(row.town_hall_level))||Number(row.town_hall_level)<1||Number(row.town_hall_level)>19?null:Number(row.town_hall_level),donations:Number(row.donations)||0,donations_received:Number(row.donations_received)||0,daily_donated:delta(row,baseline,"donations",periodStart,first,now),daily_received:delta(row,baseline,"donations_received",periodStart,first,now),clan_tag:row.clan_tag,clan_name:clan.name,clan_badge_url:clan.badge_url||null,captured_at:row.captured_at};
   });
  }));
  const latest=new Map();
  for(const group of groups)for(const row of group){const old=latest.get(row.player_tag);if(!old||new Date(row.captured_at)>new Date(old.captured_at))latest.set(row.player_tag,row);}
  const rows=[...latest.values()],updatedAt=rows.reduce((v,row)=>!v||new Date(row.captured_at)>new Date(v)?row.captured_at:v,null);
  const dailySort=(field)=>[...rows].sort((a,b)=>{const av=a[field],bv=b[field];if(av===null&&bv!==null)return 1;if(bv===null&&av!==null)return -1;return (Number(bv)||0)-(Number(av)||0);});
  return Response.json({ok:true,player_count:rows.length,top_donations:[...rows].sort((a,b)=>b.donations-a.donations).slice(0,200),top_received:[...rows].sort((a,b)=>b.donations_received-a.donations_received).slice(0,200),daily_donations:dailySort("daily_donated").slice(0,200),daily_received:dailySort("daily_received").slice(0,200),highest_levels:[...rows].sort((a,b)=>b.exp_level-a.exp_level||b.donations-a.donations).slice(0,200),updated_at:updatedAt,periods:{daily_reset:"10:30 AM",timezone:"Asia/Kolkata"}},{headers});
 }catch(error){return Response.json({ok:false,error:error?.message||"Player service could not reach Supabase."},{status:502,headers});}
}