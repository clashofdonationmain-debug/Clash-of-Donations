import { verifyAdminToken } from "./admin-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const tables=["clans","cod_current_members","cod_departed_members","cod_sync_status","cod_season_clan_latest","cod_season_player_latest","cod_season_freeze_status","cod_site_settings"];
function base(env){return env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";}
function headers(env){const k=env.SUPABASE_SERVICE_ROLE_KEY;return {apikey:k,Authorization:"Bearer "+k,Accept:"application/json","Content-Type":"application/json"};}
async function read(env,path){const r=await fetch(base(env)+"/"+path,{headers:headers(env)});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||"Database read failed.");return d;}
async function audit(env,user,action,details={}){try{await fetch(base(env)+"/cod_admin_audit_log",{method:"POST",headers:{...headers(env),Prefer:"return=minimal"},body:JSON.stringify({admin_username:user.username,admin_role:user.adminRole||"owner",action,target_type:"admin-tools",target_id:null,details})});}catch{}}
export async function onRequest({request,env}){
 try{
  const user=await verifyAdminToken(request,env);
  if((user.adminRole||"owner")!=="owner")return json({ok:false,error:"Main Admin access required."},403);
  if(request.method==="GET"){
   const url=new URL(request.url);
   if(url.searchParams.get("infra")==="1")return json({ok:true,checked_at:new Date().toISOString(),providers:[{name:"Supabase",plan:"Free plan (organization)",status:"Project ACTIVE_HEALTHY · PostgreSQL 17",usage:"Egress, database size, storage, API requests and log volume are not exposed by this connected project endpoint.",health:"CONNECTED"},{name:"Cloudflare",plan:"Plan not verified",status:"Account connection exists in ChatGPT; website runtime API token not configured/verified here.",usage:"Requests, bandwidth, Workers invocations and CPU unavailable in website runtime.",health:"PARTIAL"},{name:"Render",plan:"Plan not verified",status:"Two web services found in connected workspace; live account feed is not configured in website runtime.",usage:"CPU, memory and HTTP metrics unavailable from website runtime.",health:"PARTIAL"},{name:"GitHub",plan:"Plan not verified",status:"Repository integration is available in ChatGPT; runtime token not configured/verified.",usage:"Actions minutes and artifact storage unavailable.",health:"PARTIAL"},{name:"Domain",plan:"Registrar not connected",status:"clashofdonations.com · registrar access required.",usage:"Expiry and renewal date unavailable.",health:"NEEDS CONNECTION"}]});
   if(url.searchParams.get("backup")==="1"){
    const backup={format:"COD_BACKUP_V1",created_at:new Date().toISOString(),tables:{}};
    for(const table of tables)backup.tables[table]=await read(env,table+"?select=*");
    await audit(env,user,"backup-export",{table_count:tables.length});
    return json({ok:true,backup});
   }
   const [clans,current,departed,sync,settings]=await Promise.all([
    read(env,"clans?select=tag,name,approved,removed_at,tracking_started_at"),
    read(env,"cod_current_members?select=clan_tag,player_tag,donations,donations_received,donations_at_join,received_at_join,last_seen_at"),
    read(env,"cod_departed_members?select=clan_tag,player_tag,donations_at_leave,received_at_leave,donations_at_join,received_at_join,left_at"),
    read(env,"cod_sync_status?select=clan_tag,ok,error_code,error_message,checked_at,member_count,player_snapshots_saved,rate_limit_remaining&order=checked_at.desc"),
    read(env,"cod_site_settings?id=eq.1&select=season_key,season_start_at,season_end_at,maintenance_mode,maintenance_message")
   ]);
   const duplicateMap=new Map(), seen=new Set();let invalid=0,missingBaseline=0;
   for(const m of current||[]){const k=m.clan_tag+"|"+m.player_tag;duplicateMap.set(k,(duplicateMap.get(k)||0)+1);if(Number(m.donations)<0||Number(m.donations_received)<0)invalid++;if(m.donations_at_join==null||m.received_at_join==null)missingBaseline++;seen.add(k);}
   const duplicates=[...duplicateMap].filter(x=>x[1]>1).map(([key,count])=>({key,count}));
   const departedInvalid=(departed||[]).filter(m=>Number(m.donations_at_leave)<Number(m.donations_at_join||0)||Number(m.received_at_leave)<Number(m.received_at_join||0)).length;
   const active=(clans||[]).filter(c=>c.approved&&!c.removed_at&&c.tracking_started_at);
   const staleBefore=Date.now()-3*60*1000;
   const monitor=(active||[]).map(c=>{const s=(sync||[]).find(x=>x.clan_tag===c.tag);return {tag:c.tag,name:c.name,ok:!!s?.ok,checked_at:s?.checked_at||null,error_code:s?.error_code??null,error_message:s?.error_message||"",member_count:s?.member_count??null,stale:!s?.checked_at||new Date(s.checked_at).getTime()<staleBefore};});
   return json({ok:true,integrity:{active_clans:active.length,current_members:current.length,departed_members:departed.length,duplicate_keys:duplicates,negative_or_invalid_current:invalid,missing_join_baselines:missingBaseline,invalid_departed_counters:departedInvalid},sync:monitor,settings:settings?.[0]||{}});
  }
  if(request.method==="POST"){
   const body=await request.json();
   if(body.action!=="announcement")return json({ok:false,error:"Unsupported action."},400);
   const title=String(body.title||"").trim().slice(0,100),message=String(body.message||"").trim().slice(0,1000),active=body.active===true;
   if(!title||!message)return json({ok:false,error:"Title and message are required."},400);
   const result=await fetch(base(env)+"/cod_announcements",{method:"POST",headers:{...headers(env),Prefer:"return=representation"},body:JSON.stringify({title,message,active,updated_at:new Date().toISOString(),updated_by:user.username})});
   const data=await result.json().catch(()=>null);if(!result.ok)throw Error(data?.message||"Announcement could not be saved.");
   await audit(env,user,"announcement-save",{active});
   return json({ok:true,announcement:data?.[0]||null});
  }
  return json({ok:false,error:"Method not allowed."},405);
 }catch(e){return json({ok:false,error:e.message||"Admin tools failed."},401);}
}