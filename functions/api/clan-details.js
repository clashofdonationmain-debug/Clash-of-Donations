// Verified clan detail endpoint. Donation deltas use stored cumulative player snapshots only.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"application/json"}});
const clean=v=>String(v||"").trim().toUpperCase();
const parts=d=>{const out={};for(const p of new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d))if(p.type!=="literal")out[p.type]=Number(p.value);return out;};
const localTime=(p,h,m)=>new Date(Date.UTC(p.year,p.month-1,p.day,h,m)-330*60000);
const periods=(now,trackingStartedAt)=>{const started=new Date(trackingStartedAt||now);const today=parts(now);const resetToday=localTime(today,10,30);const daily=now>=resetToday?resetToday:new Date(resetToday.getTime()-86400000);const elapsed=Math.max(0,now.getTime()-started.getTime());const hourly=new Date(started.getTime()+Math.floor(elapsed/3600000)*3600000);return {daily,hourly,trackingStart:started,dailyFirst:started>daily,hourlyFirst:elapsed<3600000};};
const byPlayer=rows=>{const m=new Map();for(const r of rows){const t=clean(r.player_tag),old=m.get(t);if(t&&(!old||new Date(r.captured_at)>new Date(old.captured_at)))m.set(t,r);}return m;};
const firstByPlayer=rows=>{const m=new Map();for(const r of rows){const t=clean(r.player_tag),old=m.get(t);if(t&&(!old||new Date(r.captured_at)<new Date(old.captured_at)))m.set(t,r);}return m;};
const change=(a,b,now,field,periodStart)=>{if(!a||!b)return null;const at=new Date(a.captured_at),bt=new Date(b.captured_at),start=new Date(periodStart);if(!Number.isFinite(+at)||!Number.isFinite(+bt)||!Number.isFinite(+start)||now-at>15*60000||at<=bt||bt>start||start-bt>15*60000)return null;const x=Number(a[field]),y=Number(b[field]);return Number.isFinite(x)&&Number.isFinite(y)&&x>=y?x-y:null;};
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Clan detail service is not configured"},503);
 const tag=clean(new URL(request.url).searchParams.get("tag"));
 if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Valid clan tag is required"},400);
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY,headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
 const now=new Date(),p=periods(now),enc=d=>encodeURIComponent(d.toISOString()),get=path=>fetch(base+path,{headers});
 try{
  const cr=await get("/clans?select=tag,name,leader_name,leader_player_tag,description,badge_url,approved,removed_at,tracking_started_at,clan_snapshots(donated,received,member_count,captured_at)&clan_snapshots.order=captured_at.desc&clan_snapshots.limit=1&tag=eq."+encodeURIComponent(tag)+"&limit=1");
  if(!cr.ok)return json({ok:false,error:"Could not load clan profile"},502);
  const clan=(await cr.json())[0];if(!clan||!clan.approved||clan.removed_at)return json({ok:false,error:"This clan is not currently approved for tracking"},404);const p=periods(now,clan.tracking_started_at);const clanSnaps=Array.isArray(clan.clan_snapshots)?clan.clan_snapshots:[];clanSnaps.sort((a,b)=>new Date(b.captured_at)-new Date(a.captured_at));const clanLatest=clanSnaps[0]||{};
  const rosterFreshAfter=new Date(now.getTime()-10*60000).toISOString();
  const activeRes=await get("/cod_current_members?select=player_tag,donations,donations_received,player_name,exp_level,town_hall_level,last_seen_at&clan_tag=eq."+encodeURIComponent(tag)+"&last_seen_at=gte."+encodeURIComponent(rosterFreshAfter)+"&limit=100");
  if(!activeRes.ok)return json({ok:false,error:"Could not load active clan roster"},502);
  const activeMembers=await activeRes.json();
  const activeDonated=activeMembers.reduce((sum,r)=>sum+Math.max(0,Number(r.donations)||0),0);
  const activeReceived=activeMembers.reduce((sum,r)=>sum+Math.max(0,Number(r.donations_received)||0),0);
  const departedRes=await get("/cod_departed_members?select=player_tag,donations_at_leave,received_at_leave&clan_tag=eq."+encodeURIComponent(tag)+"&limit=10000");
  if(!departedRes.ok)return json({ok:false,error:"Could not load departed player records"},502);
  const departedRows=await departedRes.json();
  const departedTags=new Set(departedRows.map(r=>clean(r.player_tag)));
  const minusDonated=departedRows.reduce((sum,r)=>sum+Math.max(0,Number(r.donations_at_leave)||0),0);
  const minusReceived=departedRows.reduce((sum,r)=>sum+Math.max(0,Number(r.received_at_leave)||0),0);
  const [cur,hr,dr,hf,df]=await Promise.all([
   get("/player_snapshots?select=clan_tag,player_tag,player_name,exp_level,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=gte."+enc(p.daily)+"&order=captured_at.desc&limit=750"),
   get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=lte."+enc(p.hourly)+"&order=captured_at.desc&limit=750"),
   get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=lte."+enc(p.daily)+"&order=captured_at.desc&limit=750"),
   get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=gt."+enc(p.hourly)+"&order=captured_at.asc&limit=750"),
   get("/player_snapshots?select=player_tag,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=gt."+enc(p.daily)+"&order=captured_at.asc&limit=750")
  ]);
  if(!cur.ok||!hr.ok||!dr.ok||!hf.ok||!df.ok)return json({ok:false,error:"Could not load verified player snapshots"},502);
  const [currentRows,hourRows,dayRows,hourFirstRows,dayFirstRows]=await Promise.all([cur.json(),hr.json(),dr.json(),hf.json(),df.json()]);
  const freshCurrentRows=currentRows.filter(r=>{const t=new Date(r.captured_at).getTime();return !departedTags.has(clean(r.player_tag))&&Number.isFinite(t)&&t>=p.trackingStart.getTime()&&now.getTime()-t<=15*60000&&t<=now.getTime()+60000;});
  const afterTracking=rows=>rows.filter(r=>new Date(r.captured_at)>=p.trackingStart);
  const current=byPlayer(freshCurrentRows),hourBase=byPlayer(afterTracking(hourRows)),dayBase=byPlayer(afterTracking(dayRows)),hourFirst=firstByPlayer(afterTracking(hourFirstRows)),dayFirst=firstByPlayer(afterTracking(dayFirstRows));
  const change=(a,b,now,field,periodStart,isFirstAfterStart=false)=>{if(!a||!b)return null;const at=new Date(a.captured_at),bt=new Date(b.captured_at),start=new Date(periodStart);if(!Number.isFinite(+at)||!Number.isFinite(+bt)||!Number.isFinite(+start)||now-at>15*60000||at<=bt)return null;if(isFirstAfterStart){if(bt<start||bt-start>15*60000)return null;}else if(bt>start||start-bt>15*60000)return null;const x=Number(a[field]),y=Number(b[field]);return Number.isFinite(x)&&Number.isFinite(y)&&x>=y?x-y:null;};
  const dailyBaseline=p.dailyFirst?p.trackingStart:p.daily;\n  const players=[...current.entries()].map(([playerTag,r])=>{const h=hourBase.get(playerTag)||hourFirst.get(playerTag),d=dayBase.get(playerTag)||dayFirst.get(playerTag),hFirst=p.hourlyFirst||!hourBase.has(playerTag),dFirst=p.dailyFirst||!dayBase.has(playerTag);return {player_tag:playerTag,player_name:r.player_name,exp_level:Number(r.exp_level)||0,total_donated:Number(r.donations)||0,total_received:Number(r.donations_received)||0,hourly_donated:change(r,h,now,"donations",p.hourly,hFirst),hourly_received:change(r,h,now,"donations_received",p.hourly,hFirst),daily_donated:change(r,d,now,"donations",dailyBaseline,dFirst),daily_received:change(r,d,now,"donations_received",dailyBaseline,dFirst),captured_at:r.captured_at};}).sort((a,b)=>b.total_donated-a.total_donated);
  const updated=players.reduce((v,r)=>!v||new Date(r.captured_at)>new Date(v)?r.captured_at:v,null);
  return json({ok:true,clan:{tag:clan.tag,name:clan.name,leader:clan.leader_name,leader_player_tag:clan.leader_player_tag,description:clan.description,badge_url:clan.badge_url,member_count:Number(clanLatest.member_count)||players.length,total_donated:Number(clanLatest.donated)||0,total_received:Number(clanLatest.received)||0,minus_donated:minusDonated,minus_received:minusReceived,member_count:activeMembers.length||Number(clanLatest.member_count)||players.length},players,periods:{hour_start:p.hourly.toISOString(),daily_start:p.daily.toISOString(),timezone:"Asia/Kolkata"},updated_at:updated});
 }catch{return json({ok:false,error:"Clan detail service could not reach Supabase"},502);}
}