import { verifyAdminToken } from "./admin-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const base=env=>env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
function headers(env,extra={}){const k=env.SUPABASE_SERVICE_ROLE_KEY;return {apikey:k,Authorization:"Bearer "+k,"Content-Type":"application/json",...extra};}
async function rest(env,path,options={}){const r=await fetch(base(env)+"/"+path,{...options,headers:headers(env,options.headers||{})});const t=await r.text();let d;try{d=t?JSON.parse(t):null}catch{d=t}if(!r.ok)throw new Error(typeof d==="string"?d:(d?.message||"Database operation failed."));return d;}
async function rpc(env,name,args){return rest(env,"rpc/"+name,{method:"POST",body:JSON.stringify(args)});}
async function readAll(env,table,order,select="*",pageSize=1000){
 const endpoint=base(env)+"/"+table+"?select="+encodeURIComponent(select)+"&order="+encodeURIComponent(order);
 const page=async(start)=>{const r=await fetch(endpoint,{headers:headers(env,{Range:start+"-"+(start+pageSize-1),"Range-Unit":"items",Prefer:"count=exact"})});const raw=await r.text();let data;try{data=raw?JSON.parse(raw):null}catch{data=null;}if(!r.ok)throw Error("Backup read failed for "+table+" (HTTP "+r.status+").");if(!Array.isArray(data))throw Error("Invalid backup rows for "+table+".");const range=r.headers.get("content-range")||"",m=range.match(/\/(\d+|\*)$/);return {rows:data,total:m&&m[1]!=="*"?Number(m[1]):null};};
 const first=await page(0),rows=[...first.rows];
 if(first.total!==null){for(let start=pageSize;start<first.total;start+=pageSize){const next=await page(start),expected=Math.min(pageSize,first.total-start);if(next.rows.length!==expected)throw Error("Incomplete backup page for "+table+" at "+start+".");rows.push(...next.rows);}if(rows.length!==first.total)throw Error("Backup row count mismatch for "+table+".");}
 else{let start=first.rows.length,guard=0;while(first.rows.length===pageSize){if(++guard>1000)throw Error("Backup pagination safety limit reached for "+table+".");const next=await page(start);rows.push(...next.rows);start+=next.rows.length;if(next.rows.length<pageSize)break;}}
 return rows;
}
async function audit(env,user,action,targetType=null,targetId=null,details={}){try{await rest(env,"cod_admin_audit_log",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({admin_username:user.username,admin_role:user.adminRole||"owner",action,target_type:targetType,target_id:targetId,details})});}catch{}}
export async function onRequest({request,env}){
 try{
  const user=await verifyAdminToken(request,env);
  const host=new URL(request.url).hostname.toLowerCase();
  if(host!=="clashofdonations.com"&&host!=="www.clashofdonations.com"&&env.CF_PAGES_BRANCH&&env.CF_PAGES_BRANCH!=="main")return json({ok:false,error:"Preview sandbox is isolated. Live admin actions are disabled."},403);
  if(request.method==="GET"){
   const [requests,removals,clans,settings,activity,sync,seasonTotals]=await Promise.all([
    rest(env,"clan_requests?status=eq.pending&select=id,tag,leader_player_tag,category,requested_at&order=requested_at.asc"),
    rest(env,"clan_removal_requests?status=eq.pending&select=id,tag,leader_player_tag,requested_at&order=requested_at.asc"),
    rest(env,"clans?select=tag,name,leader_name,approved,removed_at,tracking_started_at,category,badge_url&order=name.asc"),
    user.adminRole==="owner"?rest(env,"cod_site_settings?id=eq.1&select=instagram_url,telegram_url,facebook_url,season_start_at,season_end_at,season_key,maintenance_mode,maintenance_message"):Promise.resolve([]),
    user.adminRole==="owner"?rest(env,"cod_admin_audit_log?select=id,admin_username,admin_role,action,target_type,target_id,details,created_at&order=created_at.desc&limit=100"):Promise.resolve([]),
    user.adminRole==="owner"?rest(env,"cod_sync_status?select=clan_tag,ok,error_code,error_message,checked_at,member_count,player_snapshots_saved,rate_limit_limit,rate_limit_remaining&order=checked_at.desc"):Promise.resolve([]),
    user.adminRole==="owner"?rpc(env,"cod_season_clan_totals",{}):Promise.resolve([])
   ]);
   return json({ok:true,requests,removals,clans,activity,sync,integrity:seasonTotals,adminRole:user.adminRole||"owner",settings:settings[0]||{instagram_url:"",telegram_url:"",facebook_url:""}});
  }
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405);
  const b=await request.json(),action=String(b.action||""),admin=user.username;
  const adminRole=user.adminRole||"owner";
  const secondaryAllowed=new Set(["add-clan","add-player","approve","reject","remove-approve","remove-reject","category","re-add-clan","hide","remove","restore","permanent-remove"]);
  if(adminRole==="secondary"&&!secondaryAllowed.has(action))return json({ok:false,error:"This action is reserved for the Main Admin."},403);
  if(action==="backup-export"){
   if(adminRole!=="owner")return json({ok:false,error:"Only the Main Admin can export backups."},403);
   const backupTables=[
 ["cod_site_settings","id.asc","*"],["clans","id.asc","*"],["clan_requests","id.asc","*"],["clan_removal_requests","id.asc","*"],
 ["cod_current_members","clan_tag.asc,player_tag.asc","*"],["cod_departed_members","id.asc","*"],
 ["cod_daily_clan_totals_cache","clan_tag.asc,window_start.asc","*"],["player_snapshots","id.asc","*"],["clan_snapshots","id.asc","*"],
 ["cod_sync_status","clan_tag.asc","*"],["cod_season_clan_latest","season_key.asc,clan_tag.asc","*"],
 ["cod_season_player_latest","season_key.asc,clan_tag.asc,player_tag.asc","*"],["cod_season_freeze_status","season_key.asc,clan_tag.asc","*"],
 ["cod_admin_accounts","id.asc","id,username,role,active,session_version,created_by,created_at,updated_at"],
 ["cod_admin_audit_log","id.asc","*"],["cod_announcements","id.asc","*"],["cod_storage_objects","id.asc","*"]
];
   const backup={format:"COD_BACKUP_V2",created_at:new Date().toISOString(),project:"clash-of-donations",tables:{},validation:{status:"in_progress",table_count:backupTables.length,row_counts:{},total_rows:0}};
   for(const [table,order,projection] of backupTables){
    const rows=await readAll(env,table,order,projection);
    backup.tables[table]=rows;backup.validation.row_counts[table]=rows.length;backup.validation.total_rows+=rows.length;
   }
   backup.validation.status="passed";backup.validation.completed_at=new Date().toISOString();
   await audit(env,user,action,"backup","full-export",{table_count:backupTables.length,total_rows:backup.validation.total_rows,row_counts:backup.validation.row_counts});
   return new Response(JSON.stringify(backup),{status:200,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Content-Disposition":"attachment; filename=cod-backup-"+new Date().toISOString().slice(0,10)+".json"}});
  }
  if(action==="add-clan"){
   await audit(env,user,action,"clan",String(b.tag||"").toUpperCase());
   const tag=String(b.tag||"").trim().toUpperCase(),category=String(b.category||"fair");
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)||!["ac","fair","private"].includes(category))throw new Error("Enter a valid Clan Tag and category.");
   if(!env.COC_API_TOKEN)throw new Error("Official Clash of Clans API token is not configured.");
   const existing=await rest(env,"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag");
   if(existing.length)throw new Error("This clan is already registered.");
   const activeClans=await rest(env,"clans?approved=eq.true&tracking_started_at=not.is.null&removed_at=is.null&select=tag");
   if(activeClans.length>=30)throw new Error("COD has reached its 30-clan tracking limit. Remove or archive a clan before adding another.");
   const cr=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!cr.ok)throw new Error("Official Clash of Clans API could not find this clan (HTTP "+cr.status+").");
   const clan=await cr.json(),leader=(clan.memberList||[]).find(m=>m.role==="leader");
   const badge=clan.badgeUrls?.medium||clan.badgeUrls?.large||clan.badgeUrls?.small||null;
   await rest(env,"clans",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({tag:clan.tag||tag,name:clan.name||tag,leader_name:leader?.name||"",description:clan.description||"",category,approved:true,tracking_started_at:new Date().toISOString(),badge_url:badge})});
   return json({ok:true,message:"Clan added using official Clash of Clans data.",clan:{tag:clan.tag||tag,name:clan.name||tag}});
  }
  if(action==="add-player"){
   const clanTag=String(b.clan_tag||"").trim().toUpperCase(),playerTag=String(b.player_tag||"").trim().toUpperCase();
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(clanTag)||!/^#[0289PYLQGRJCUV]{3,15}$/.test(playerTag))throw new Error("Enter valid Clan Tag and Player Tag.");
   if(!env.COC_API_TOKEN)throw new Error("Official Clash of Clans API token is not configured.");
   const clans=await rest(env,"clans?tag=eq."+encodeURIComponent(clanTag)+"&approved=eq.true&removed_at=is.null&select=tag");
   if(!clans.length)throw new Error("Choose an active COD clan.");
   const cr=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(clanTag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!cr.ok)throw new Error("Official Clash of Clans API could not verify this clan.");
   const clan=await cr.json(),member=(clan.memberList||[]).find(x=>String(x.tag||"").toUpperCase()===playerTag);
   if(!member)throw new Error("This player is not currently in the selected clan according to the official API.");
   const existing=await rest(env,"cod_current_members?clan_tag=eq."+encodeURIComponent(clanTag)+"&player_tag=eq."+encodeURIComponent(playerTag)+"&select=player_tag");
   if(existing.length)throw new Error("This player is already tracked in this clan.");
   const joinedAt=new Date().toISOString(),donations=Math.max(0,Number(member.donations)||0),received=Math.max(0,Number(member.donationsReceived)||0);
   await rest(env,"cod_current_members",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({clan_tag:clanTag,player_tag:playerTag,player_name:member.name||"",exp_level:Math.max(0,Number(member.expLevel)||0),town_hall_level:member.townHallLevel||null,donations,donations_received:received,last_seen_at:joinedAt,joined_at:joinedAt,donations_at_join:donations,received_at_join:received})});
   await rest(env,"player_snapshots",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({clan_tag:clanTag,player_tag:playerTag,player_name:member.name||"",exp_level:Math.max(0,Number(member.expLevel)||0),town_hall_level:member.townHallLevel||null,donations,donations_received:received,captured_at:joinedAt})});
   await audit(env,user,action,"player",playerTag,{clan_tag:clanTag});
   return json({ok:true,message:"Player added using verified official clan roster data. Donation tracking starts from this baseline.",player:{tag:playerTag,name:member.name||""}});
  }
  if(action==="season-time"){
   await audit(env,user,action,"settings","season");
   const raw=String(b.season_end_at||"").trim();
   const end=new Date(raw);
   if(!raw||!Number.isFinite(end.getTime())||end.getTime()<=Date.now())throw new Error("Choose a future season end date and time.");
   const current=await rest(env,"cod_site_settings?id=eq.1&select=season_start_at,season_end_at,season_key");
   const old=current[0]||{};
   const oldEnd=old.season_end_at?new Date(old.season_end_at):null;
   const isNew=!old.season_key||(oldEnd&&Number.isFinite(oldEnd.getTime())&&oldEnd.getTime()<=Date.now());
   const start=isNew?(oldEnd&&Number.isFinite(oldEnd.getTime())?oldEnd.toISOString():new Date().toISOString()):(old.season_start_at||new Date().toISOString());
   const key=isNew?"COD-"+start.replace(/[-:.TZ]/g,"").slice(0,14):old.season_key;
   await rest(env,"cod_site_settings?id=eq.1",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({season_start_at:start,season_end_at:end.toISOString(),season_key:key,updated_at:new Date().toISOString()})});
   return json({ok:true,message:"Season end time saved. The live countdown is now active.",season_start_at:start,season_end_at:end.toISOString(),season_key:key});
  }
  if(action==="social-links"){
   await audit(env,user,action,"settings","social-links");
   const clean=(v)=>{const value=String(v||"").trim();if(!value)return "";let u;try{u=new URL(value)}catch{throw new Error("Enter valid social media URLs.");}if(u.protocol!=="https:")throw new Error("Social links must use HTTPS.");return u.toString();};
   const instagram_url=clean(b.instagram_url),telegram_url=clean(b.telegram_url),facebook_url=clean(b.facebook_url);
   await rest(env,"cod_site_settings?id=eq.1",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({instagram_url,telegram_url,facebook_url,updated_at:new Date().toISOString()})});
   return json({ok:true,message:"Social links saved."});
  }
  if(action==="approve"){
   await audit(env,user,action,"clan-request",String(b.request_id||""));
   const id=Number(b.request_id),category=String(b.category||"");
   if(!Number.isSafeInteger(id)||id<1||!["ac","fair","private"].includes(category))throw new Error("Invalid request or clan category.");
   const pending=await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending&select=tag,leader_player_tag");
   if(!pending.length)throw new Error("Pending join request not found or already reviewed.");
   if(!env.COC_API_TOKEN)throw new Error("Official Clash of Clans API token is not configured.");
   const req=pending[0],cr=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(req.tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!cr.ok)throw new Error("Official Clash of Clans API could not verify clan details (HTTP "+cr.status+").");
   const clan=await cr.json(),leader=(clan.memberList||[]).find(m=>String(m.tag||"").toUpperCase()===String(req.leader_player_tag).toUpperCase()&&m.role==="leader");
   if(!leader)throw new Error("The requester is no longer the current clan leader.");
   const activeClans=await rest(env,"clans?approved=eq.true&tracking_started_at=not.is.null&removed_at=is.null&select=tag");
   if(activeClans.length>=30)throw new Error("COD has reached its 30-clan tracking limit. Remove a clan before approving another request.");
   const result=await rpc(env,"cod_approve_clan_request",{p_request_id:id,p_admin_id:admin,p_clan_name:clan.name||req.tag,p_leader_name:leader.name||"",p_description:clan.description||"",p_category:category});
   return json({ok:true,result});
  }
  if(action==="reject"){
   await audit(env,user,action,"clan-request",String(b.request_id||""));
   const id=Number(b.request_id);if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid request ID.");
   const rows=await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending&select=id");
   if(!rows.length)throw new Error("Pending request not found or already reviewed.");
   await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"rejected",reviewed_at:new Date().toISOString(),reviewed_by:admin})});
   return json({ok:true});
  }
  if(action==="remove-approve"||action==="remove-reject"){
   await audit(env,user,action,"clan-removal-request",String(b.request_id||""));
   const id=Number(b.request_id);if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid removal request ID.");
   const result=await rpc(env,"cod_review_clan_removal",{p_request_id:id,p_decision:action==="remove-approve"?"approve":"reject",p_admin_id:admin});
   return json({ok:true,result});
  }
  if(action==="category"){
   await audit(env,user,action,"clan",String(b.tag||"").toUpperCase(),{category:b.category});
   const tag=String(b.tag||"").toUpperCase(),category=String(b.category||"");
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)||!["ac","fair","private"].includes(category))throw new Error("Invalid clan tag or category.");
   const rows=await rest(env,"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag");
   if(!rows.length)throw new Error("Clan not found.");
   await rest(env,"clans?tag=eq."+encodeURIComponent(tag),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({category})});
   return json({ok:true});
  }
  if(action==="re-add-clan"){
   await audit(env,user,action,"clan",String(b.tag||"").toUpperCase());
   const tag=String(b.tag||"").trim().toUpperCase();
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))throw new Error("Invalid clan tag.");
   if(!env.COC_API_TOKEN)throw new Error("Official Clash of Clans API token is not configured.");
   const rows=await rest(env,"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag,removed_at,category");
   if(!rows.length||!rows[0].removed_at)throw new Error("This clan is not permanently removed.");
   const activeClans=await rest(env,"clans?approved=eq.true&tracking_started_at=not.is.null&removed_at=is.null&select=tag");
   if(activeClans.length>=30)throw new Error("COD has reached its 30-clan tracking limit. Remove another clan before adding this one again.");
   const cr=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!cr.ok)throw new Error("Official Clash of Clans API could not find this clan (HTTP "+cr.status+").");
   const clan=await cr.json(),members=Array.isArray(clan.memberList)?clan.memberList:[];
   if(!members.length||(Number(clan.members)>0&&members.length!==Number(clan.members)))throw new Error("Official API returned an empty or incomplete roster. The clan was not re-added.");
   const leader=members.find(m=>m.role==="leader");
   const startedAt=new Date().toISOString();
   // A permanently removed clan always starts a completely fresh COD baseline.
   // Clear every clan-scoped live, snapshot, cache, and season aggregate before tracking resumes.
   const q=encodeURIComponent(tag),del={method:"DELETE",headers:{Prefer:"return=minimal"}};
   for(const table of ["cod_current_members","cod_departed_members","cod_daily_clan_totals_cache","cod_season_clan_latest","cod_season_player_latest","cod_season_freeze_status","cod_sync_status","player_snapshots","clan_snapshots"]){
    await rest(env,table+"?clan_tag=eq."+q,del);
   }
   await rest(env,"clans?tag=eq."+q,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({approved:true,removed_at:null,tracking_started_at:startedAt,name:clan.name||tag,leader_name:leader?.name||"",leader_player_tag:leader?.tag||null,description:clan.description||"",badge_url:clan.badgeUrls?.medium||clan.badgeUrls?.small||null})});
   return json({ok:true,message:"Clan re-added with a completely fresh baseline. Old donation and season history was cleared; live tracking starts on the next scheduled sync."});
  }
  if(action==="hide"||action==="remove"||action==="restore"||action==="permanent-remove"){
   await audit(env,user,action,"clan",String(b.tag||"").toUpperCase());
   const tag=String(b.tag||"").toUpperCase();if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))throw new Error("Invalid clan tag.");
   const rows=await rest(env,"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag,removed_at");if(!rows.length)throw new Error("Clan not found.");
   if(action==="restore"&&rows[0].removed_at)throw new Error("This clan was permanently removed and cannot be restored.");
   const patch=action==="restore"?{approved:true}:action==="permanent-remove"?{approved:false,tracking_started_at:null,removed_at:new Date().toISOString()}:{approved:false};
   await rest(env,"clans?tag=eq."+encodeURIComponent(tag),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(patch)});
   return json({ok:true,message:action==="permanent-remove"?"Clan permanently removed from live tracking. Saved history was preserved.":undefined});
  }
  if(action==="site-lock"){
   await audit(env,user,action,"settings","site-lock",{locked:b.locked===true});
   const locked=b.locked===true;
   const message=String(b.message||"We are performing a scheduled update. Please check back soon.").trim().slice(0,240);
   await rest(env,"cod_site_settings?id=eq.1",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({maintenance_mode:locked,maintenance_message:message,updated_at:new Date().toISOString()})});
   return json({ok:true,maintenance_mode:locked,message:locked?"Site locked. Only admins can access COD.":"Site opened for everyone."});
  }
  throw new Error("Unknown admin action.");
 }catch(e){return json({ok:false,error:e.message||"Admin operation failed."},401);}
}