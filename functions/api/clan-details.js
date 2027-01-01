// Verified clan detail endpoint. Donation deltas use stored cumulative player snapshots only.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store, no-cache, must-revalidate, max-age=0","Content-Type":"application/json"}});
const clean=v=>String(v||"").trim().toUpperCase();
const parts=d=>{const out={};for(const p of new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d))if(p.type!=="literal")out[p.type]=Number(p.value);return out;};
const localTime=(p,h,m)=>new Date(Date.UTC(p.year,p.month-1,p.day,h,m)-330*60000);
const periods=(now,trackingStartedAt)=>{const started=new Date(trackingStartedAt||now);const today=parts(now);const resetToday=localTime(today,10,30);const daily=now>=resetToday?resetToday:new Date(resetToday.getTime()-86400000);const elapsedSinceDaily=Math.max(0,now.getTime()-daily.getTime());const hourlyBoundary=new Date(daily.getTime()+Math.floor(elapsedSinceDaily/3600000)*3600000);const hourly=started>hourlyBoundary?started:hourlyBoundary;return {daily,hourly,trackingStart:started,dailyFirst:started>daily,hourlyFirst:started>hourlyBoundary};};
const byPlayer=rows=>{const m=new Map();for(const r of rows){const t=clean(r.player_tag),old=m.get(t);if(t&&(!old||new Date(r.captured_at)>new Date(old.captured_at)))m.set(t,r);}return m;};
const memberBaseline=v=>v===null||v===undefined||v===""?null:Number(v);
const seasonBaselineDelta=(current,baseline)=>{
 if(baseline===null||!Number.isFinite(baseline)||!Number.isFinite(current))return null;
 return current>=baseline?current-baseline:Math.max(0,current);
};
const firstByPlayer=rows=>{const m=new Map();for(const r of rows){const t=clean(r.player_tag),old=m.get(t);if(t&&(!old||new Date(r.captured_at)<new Date(old.captured_at)))m.set(t,r);}return m;};
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Clan detail service is not configured"},503);
 const tag=clean(new URL(request.url).searchParams.get("tag"));
 if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))return json({ok:false,error:"Valid clan tag is required"},400);
 const cacheKey=new Request(new URL(request.url).toString(),{method:"GET"});
 // Donation periods are time-sensitive; never serve a stale edge-cached player snapshot.
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY,headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
 const now=new Date(),enc=d=>encodeURIComponent(d.toISOString()),requestSignal=()=>AbortSignal.timeout(12000),get=path=>fetch(base+path,{headers,signal:requestSignal(),cache:"no-store"});
 try{
  const cr=await get("/clans?select=tag,name,leader_name,leader_player_tag,description,badge_url,approved,removed_at,tracking_started_at,clan_snapshots(donated,received,member_count,captured_at)&clan_snapshots.order=captured_at.desc&clan_snapshots.limit=1&tag=eq."+encodeURIComponent(tag)+"&limit=1");
  if(!cr.ok)return json({ok:false,error:"Could not load clan profile"},502);
  const clan=(await cr.json())[0];if(!clan||!clan.approved||clan.removed_at)return json({ok:false,error:"This clan is not currently approved for tracking"},404);const p=periods(now,clan.tracking_started_at);const clanSnaps=Array.isArray(clan.clan_snapshots)?clan.clan_snapshots:[];clanSnaps.sort((a,b)=>new Date(b.captured_at)-new Date(a.captured_at));const clanLatest=clanSnaps[0]||{};
  // Last successfully synced roster remains the fallback during a short upstream sync delay.
  // These three reads do not depend on one another. Run them together so
  // detail-page latency is close to the slowest query, not the sum of all queries.
  // Optional period/departed RPCs must never block the core clan roster.
  const optionalPost=(name,body)=>fetch(base+"/rpc/"+name,{
   method:"POST",headers:{...headers,"Content-Type":"application/json"},signal:requestSignal(),cache:"no-store",
   body:JSON.stringify(body)
  }).catch(()=>null);
  const [activeResult,departedRes,snapshotRes,officialRosterRes]=await Promise.all([
   (async()=>{
    let response=await get("/cod_current_members?select=player_tag,donations,donations_received,donations_at_join,received_at_join,player_name,exp_level,town_hall_level,last_seen_at,joined_at&clan_tag=eq."+encodeURIComponent(tag)+"&order=last_seen_at.desc&limit=100").catch(()=>null);
    // Keep the roster visible if optional timestamp/level columns differ in an older database schema.
    if(!response||!response.ok){
     response=await get("/cod_current_members?select=player_tag,donations,donations_received,player_name,exp_level&clan_tag=eq."+encodeURIComponent(tag)+"&limit=100").catch(()=>null);
    }
    // Last-resort roster source: the verified player snapshot table. This avoids
    // a missing/stale cod_current_members view blanking every clan's detail page.
    if(!response||!response.ok){
     const since=new Date(Date.now()-20*60*1000).toISOString();
     response=await get("/player_snapshots?select=player_tag,player_name,exp_level,donations,donations_received,captured_at&clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=gte."+encodeURIComponent(since)+"&order=captured_at.desc&limit=500").catch(()=>null);
    }
    return response;
   })(),
   optionalPost("cod_departed_totals",{p_clan_tags:[tag]}),
   optionalPost("cod_clan_detail_snapshots",{
    p_clan_tag:tag,p_now:now.toISOString(),p_hourly_start:p.hourly.toISOString(),
    p_daily_start:p.daily.toISOString(),p_tracking_start:p.trackingStart.toISOString()
   }),
   env.COC_API_TOKEN?fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(tag),{
    headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"},
    signal:requestSignal(),cache:"no-store"
   }).catch(()=>null):Promise.resolve(null)
  ]);
  const activeRes=activeResult;
  if(!activeRes?.ok)return json({ok:false,error:"Could not load saved clan roster"},502);
  // Donation totals and period snapshots are enhancements, not prerequisites
  // for showing the verified roster. A failed secondary RPC must not blank the
  // entire clan page: current roster values are a safe fallback.
  let [activeMembers,departedRows,snapshotData]=await Promise.all([
   activeRes.json(),
   departedRes?.ok?departedRes.json().catch(()=>[]):Promise.resolve([]),
   snapshotRes?.ok?snapshotRes.json().catch(()=>({})):Promise.resolve({})
  ]);
  let officialRoles=new Map(),roleSourceStatus="unavailable",officialMemberCount=null;
  if(officialRosterRes){
   roleSourceStatus="http-"+officialRosterRes.status;
   if(officialRosterRes.ok){
    const rolePayload=await officialRosterRes.json().catch(()=>null);
    if(Number.isInteger(Number(rolePayload?.members))&&rolePayload.members!==null)officialMemberCount=Number(rolePayload.members);
    if(Array.isArray(rolePayload?.memberList)&&rolePayload.memberList.length>0){
     const officialTags=new Set();
     officialRoles=new Map(rolePayload.memberList.map(item=>{
      const playerTag=clean(item.tag);if(playerTag)officialTags.add(playerTag);
      const raw=String(item.role||"").trim().toLowerCase().replace(/[ _-]/g,"");
      const role=raw==="leader"?"leader":raw==="coleader"?"coLeader":raw==="admin"||raw==="elder"?"elder":raw==="member"?"member":null;
      return [playerTag,role];
     }).filter(([playerTag,role])=>playerTag&&role));
     const officialCount=Number(rolePayload.members);
     if(Number.isInteger(officialCount)&&officialCount===officialTags.size){
      activeMembers=activeMembers.filter(member=>officialTags.has(clean(member.player_tag)));
      roleSourceStatus="ok";
     }else roleSourceStatus="roster-count-mismatch";
    }else roleSourceStatus="member-list-missing";
   }
  }else roleSourceStatus=env.COC_API_TOKEN?"request-failed":"token-missing";
  const activePlayerTags=new Set(activeMembers.map(m=>clean(m.player_tag)));
  const departed=departedRows[0]||{};
  const minusDonated=Number(departed.donated)||0;
  const minusReceived=Number(departed.received)||0;
  const currentRows=Array.isArray(snapshotData?.current)?snapshotData.current:[];
  const hourRows=Array.isArray(snapshotData?.hour_before)?snapshotData.hour_before:[];
  const dayRows=Array.isArray(snapshotData?.day_before)?snapshotData.day_before:[];
  const hourFirstRows=Array.isArray(snapshotData?.hour_after)?snapshotData.hour_after:[];
  const dayFirstRows=Array.isArray(snapshotData?.day_after)?snapshotData.day_after:[];
  const afterTracking=rows=>rows.filter(r=>new Date(r.captured_at)>=p.trackingStart);
  const current=byPlayer(currentRows.filter(r=>activePlayerTags.has(clean(r.player_tag))&&new Date(r.captured_at)<=now));
  // Rejoined/current members can appear in the live roster before their next player snapshot is stored.
  // Keep them visible using the latest successful roster row; period deltas remain unknown until a baseline exists.
  for(const member of activeMembers){
   const playerTag=clean(member.player_tag);
   if(!playerTag)continue;
   const existing=current.get(playerTag);
   if(existing){
    // Snapshot rows provide the freshest counters; current-member rows provide the season baseline.
    existing.donations_at_join=member.donations_at_join;
    existing.received_at_join=member.received_at_join;
    continue;
   }
   current.set(playerTag,{
    clan_tag:tag,player_tag:playerTag,player_name:member.player_name,
    exp_level:member.exp_level,donations:member.donations,
    donations_received:member.donations_received,donations_at_join:member.donations_at_join,
    received_at_join:member.received_at_join,captured_at:member.last_seen_at
   });
  }
  const hourBase=byPlayer(afterTracking(hourRows)),dayBase=byPlayer(afterTracking(dayRows));
  const joinedAtByPlayer=new Map(activeMembers.map(member=>[clean(member.player_tag),new Date(member.joined_at||p.trackingStart)]));
  const dailyBaseline=p.dailyFirst?p.trackingStart:p.daily;
  // RPC row order is not guaranteed. Select the earliest snapshot after each
  // player's period start, otherwise a descending result can choose a much
  // later row and incorrectly mark the baseline unavailable (>15 min).
  const firstAfterStart=(rows,startForPlayer)=>{
   const result=new Map();
   for(const row of rows){
    const tag=clean(row.player_tag),start=startForPlayer.get(tag);
    if(!tag||!start)continue;
    const captured=new Date(row.captured_at);
    if(!Number.isFinite(captured.getTime())||captured<start)continue;
    const previous=result.get(tag);
    if(!previous||captured<new Date(previous.captured_at))result.set(tag,row);
   }
   return result;
  };
  const hourStartByPlayer=new Map([...joinedAtByPlayer].map(([tag,joined])=>[tag,joined>p.hourly?joined:p.hourly]));
  const dailyStartByPlayer=new Map([...joinedAtByPlayer].map(([tag,joined])=>[tag,joined>dailyBaseline?joined:dailyBaseline]));
  const hourAfterJoin=firstAfterStart(afterTracking(hourFirstRows),hourStartByPlayer);
  const dayAfterJoin=firstAfterStart(afterTracking(dayFirstRows),dailyStartByPlayer);
  const change=(a,b,field,periodStart,isFirstAfterStart=false)=>{if(!a||!b)return null;const at=new Date(a.captured_at),bt=new Date(b.captured_at),start=new Date(periodStart);if(!Number.isFinite(+at)||!Number.isFinite(+bt)||!Number.isFinite(+start)||now-at>15*60000||at<=bt)return null;if(isFirstAfterStart){if(bt<start||bt-start>15*60000)return null;}else if(bt>start)return null;const x=Number(a[field]),y=Number(b[field]);return Number.isFinite(x)&&Number.isFinite(y)?(x>=y?x-y:Math.max(0,x)):null;};
  const players=[...current.entries()].map(([playerTag,r])=>{
   const joinedAt=joinedAtByPlayer.get(playerTag)||p.trackingStart;
   const hourStart=hourStartByPlayer.get(playerTag)||p.hourly;
   const dailyStart=dailyStartByPlayer.get(playerTag)||dailyBaseline;
   const useFirstHour=p.hourlyFirst||joinedAt>=p.hourly;
   const hBefore=hourBase.get(playerTag);
   const hAfter=hourAfterJoin.get(playerTag);
   let h,hFirst;
   if(useFirstHour){h=hAfter;hFirst=true;}
   else{
    const hasBefore=!!hBefore;
    h=hasBefore?hBefore:hAfter;
    hFirst=!hasBefore;
   }
   const useFirstDay=p.dailyFirst||joinedAt>=p.daily;
   const dBefore=dayBase.get(playerTag);
   const hasDayBefore=!!dBefore;
   const d=useFirstDay?dayAfterJoin.get(playerTag):(hasDayBefore?dBefore:dayAfterJoin.get(playerTag));
   const dFirst=useFirstDay||!hasDayBefore;
   const seasonDonation=Number(r.donations),seasonDonationBase=memberBaseline(r.donations_at_join);
  const seasonReceived=Number(r.donations_received),seasonReceivedBase=memberBaseline(r.received_at_join);
  // Supercell's donations/donationsReceived counters are already current-season
  // counters. Do not subtract a clan-join baseline: that hides valid donations
  // made earlier in this season before the player joined this tracked clan.
  const totalDonated=Number.isFinite(seasonDonation)?Math.max(0,seasonDonation):null;
  const totalReceived=Number.isFinite(seasonReceived)?Math.max(0,seasonReceived):null;
  return {
    player_tag:playerTag,player_name:r.player_name,exp_level:Number(r.exp_level)||0,
    role:officialRoles.get(playerTag)||(clean(clan.leader_player_tag)===playerTag?"leader":"member"),
    total_donated:totalDonated,
    total_received:totalReceived,
    hourly_donated:joinedAt>hourStart?(Number(r.donations)>=Number(r.donations_at_join)?Number(r.donations)-Number(r.donations_at_join):Math.max(0,Number(r.donations)||0)):change(r,h,"donations",hourStart,hFirst),
    hourly_received:joinedAt>hourStart?(Number(r.donations_received)>=Number(r.received_at_join)?Number(r.donations_received)-Number(r.received_at_join):Math.max(0,Number(r.donations_received)||0)):change(r,h,"donations_received",hourStart,hFirst),
    daily_donated:joinedAt>dailyStart?(Number(r.donations)>=Number(r.donations_at_join)?Number(r.donations)-Number(r.donations_at_join):Math.max(0,Number(r.donations)||0)):change(r,d,"donations",dailyStart,dFirst),
    daily_received:joinedAt>dailyStart?(Number(r.donations_received)>=Number(r.received_at_join)?Number(r.donations_received)-Number(r.received_at_join):Math.max(0,Number(r.donations_received)||0)):change(r,d,"donations_received",dailyStart,dFirst),
    captured_at:r.captured_at
   };
  }).sort((a,b)=>b.total_donated-a.total_donated);
  const updated=players.reduce((v,r)=>!v||new Date(r.captured_at)>new Date(v)?r.captured_at:v,null);
  const seasonTotalsComplete=players.every(player=>player.total_donated!==null&&player.total_received!==null);
  const response=json({ok:true,clan:{tag:clan.tag,name:clan.name,leader:clan.leader_name,leader_player_tag:clan.leader_player_tag,description:clan.description,badge_url:clan.badge_url,total_donated:seasonTotalsComplete?players.reduce((sum,player)=>sum+player.total_donated,0):null,total_received:seasonTotalsComplete?players.reduce((sum,player)=>sum+player.total_received,0):null,season_totals_complete:seasonTotalsComplete,minus_donated:minusDonated,minus_received:minusReceived,member_count:officialMemberCount!==null?officialMemberCount:(Number.isFinite(Number(clanLatest.member_count))&&clanLatest.member_count!==null?Number(clanLatest.member_count):activeMembers.length||players.length)},players,role_debug:{source:roleSourceStatus,matched:players.filter(player=>player.role).length,received:officialRoles.size},periods:{hour_start:p.hourly.toISOString(),daily_start:p.daily.toISOString(),timezone:"Asia/Kolkata"},updated_at:updated});
  try{await caches.default.put(cacheKey,response.clone());}catch{}
  return response;
 }catch{return json({ok:false,error:"Clan detail service could not reach Supabase"},502);}
}
