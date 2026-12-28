import { verifyAdminToken } from "./admin-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const backupTables=[
 ["clans","id.asc","*"],
 ["clan_requests","id.asc","*"],
 ["clan_removal_requests","id.asc","*"],
 ["cod_current_members","clan_tag.asc,player_tag.asc","*"],
 ["cod_departed_members","id.asc","*"],
 ["cod_daily_clan_totals_cache","clan_tag.asc,window_start.asc","*"],
 ["cod_sync_status","clan_tag.asc","*"],
 ["cod_season_clan_latest","season_key.asc,clan_tag.asc","*"],
 ["cod_season_player_latest","season_key.asc,clan_tag.asc,player_tag.asc","*"],
 ["cod_season_freeze_status","season_key.asc,clan_tag.asc","*"],
 ["cod_site_settings","id.asc","*"],
 ["cod_admin_accounts","id.asc","id,username,role,active,session_version,created_by,created_at,updated_at"],
 ["cod_admin_audit_log","id.asc","*"],
 ["cod_announcements","id.asc","*"],
 ["cod_storage_objects","id.asc","*"],
 ["player_snapshots","id.asc","*"],
 ["clan_snapshots","id.asc","*"]
];
function base(env){return env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";}
function headers(env){const k=env.SUPABASE_SERVICE_ROLE_KEY;return {apikey:k,Authorization:"Bearer "+k,Accept:"application/json","Content-Type":"application/json"};}
async function read(env,path){const r=await fetch(base(env)+"/"+path,{headers:headers(env)});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||"Database read failed.");return d;}
async function readAll(env,table,order,select="*",pageSize=1000){
 const endpoint=base(env)+"/"+table+"?select="+encodeURIComponent(select)+"&order="+encodeURIComponent(order);
 const fetchPage=async(start)=>{
  const end=start+pageSize-1;
  const r=await fetch(endpoint,{headers:{...headers(env),Range:start+"-"+end,"Range-Unit":"items",Prefer:"count=exact"}});
  const d=await r.json().catch(()=>null);
  if(!r.ok)throw Error("Backup read failed for "+table+" (HTTP "+r.status+"): "+(d?.message||"Database error."));
  if(!Array.isArray(d))throw Error("Backup read returned invalid rows for "+table+".");
  const range=r.headers.get("content-range")||"";
  const match=range.match(/\/(\d+|\*)$/);
  return {rows:d,total:match&&match[1]!=="*"?Number(match[1]):null};
 };
 const first=await fetchPage(0),rows=[...first.rows];
 if(first.total!==null){
  for(let start=pageSize;start<first.total;start+=pageSize){
   const page=await fetchPage(start);
   const expected=Math.min(pageSize,first.total-start);
   if(page.rows.length!==expected)throw Error("Backup is incomplete for "+table+": expected "+expected+" rows at offset "+start+", received "+page.rows.length+".");
   rows.push(...page.rows);
  }
  if(rows.length!==first.total)throw Error("Backup row-count validation failed for "+table+".");
 }else{
  let start=first.rows.length,guard=0;
  while(first.rows.length===pageSize&&start>0){
   if(++guard>1000)throw Error("Backup pagination safety limit reached for "+table+".");
   const page=await fetchPage(start);
   rows.push(...page.rows);start+=page.rows.length;
   if(page.rows.length<pageSize)break;
  }
 }
 return {rows,total:first.total??rows.length};
}
async function audit(env,user,action,details={}){try{await fetch(base(env)+"/cod_admin_audit_log",{method:"POST",headers:{...headers(env),Prefer:"return=minimal"},body:JSON.stringify({admin_username:user.username,admin_role:user.adminRole||"owner",action,target_type:"admin-tools",target_id:null,details})});}catch{}}
export async function onRequest({request,env}){
 try{
  const user=await verifyAdminToken(request,env);
  if((user.adminRole||"owner")!=="owner")return json({ok:false,error:"Main Admin access required."},403);
  if(request.method==="GET"){
   const url=new URL(request.url);
   if(url.searchParams.get("infra")==="1"){
    const checked_at=new Date().toISOString(), since=new Date(Date.now()-30*86400000).toISOString(), until=checked_at;
    const providers=[];
    const safe=async(url,init={})=>{const r=await fetch(url,{...init,signal:AbortSignal.timeout(8000)});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||d?.error||("HTTP "+r.status));return d;};
    const add=(name,plan,status,usage,health,details={})=>providers.push({name,plan,status,usage,health,details});
    // Supabase Management API: scoped PAT required for real project metrics.
    if(env.SUPABASE_ACCESS_TOKEN){
     try{
      const [metrics,counts]=await Promise.all([
       safe("https://api.supabase.com/v1/projects/uadpeouexintxgaxathl/analytics/metrics",{headers:{Authorization:"Bearer "+env.SUPABASE_ACCESS_TOKEN}}),
       safe("https://api.supabase.com/v1/projects/uadpeouexintxgaxathl/analytics/endpoints/usage.api-counts?interval=1day",{headers:{Authorization:"Bearer "+env.SUPABASE_ACCESS_TOKEN}})
      ]);
      add("Supabase","Free plan","Project ACTIVE_HEALTHY · PostgreSQL 17","Live project metrics and API request counts retrieved.", "CONNECTED",{metrics,api_counts:counts});
     }catch(e){add("Supabase","Free plan","Management API connection failed",e.message,"ERROR");}
    }else add("Supabase","Free plan","Project ACTIVE_HEALTHY · PostgreSQL 17","Live Egress/database/storage/API metrics require SUPABASE_ACCESS_TOKEN (scoped analytics read).","NEEDS TOKEN");
    // Cloudflare account usage: read-only token with Billing Read + Workers Observability Read.
    if(env.CLOUDFLARE_API_TOKEN&&env.CLOUDFLARE_ACCOUNT_ID){
     try{
      const headers={Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN};
      const usage=await safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/billing/usage?metrics=workersRequests,workersKVReads&since="+encodeURIComponent(since.slice(0,10)+"T00:00:00Z")+"&until="+encodeURIComponent(until)+"&time_delta=day&limit=40",{headers});
      add("Cloudflare","Account plan via dashboard","Account API connected","Workers Requests and KV Reads usage retrieved (billing API availability depends on account entitlement).", "CONNECTED",usage.result||usage);
     }catch(e){add("Cloudflare","Plan unavailable","Usage API request failed",e.message,"ERROR");}
    }else add("Cloudflare","Plan unavailable","Account token not configured","Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID as server-side secrets. Token needs read-only Account/Billing and Workers Observability permissions.","NEEDS TOKEN");
    // Render service inventory and performance metrics.
    if(env.RENDER_API_KEY){
     try{
      const services=await safe("https://api.render.com/v1/services?limit=100",{headers:{Authorization:"Bearer "+env.RENDER_API_KEY,Accept:"application/json"}});
      const rows=Array.isArray(services)?services.map(x=>x.service||x):[];
      const metrics=[];
      for(const item of rows.filter(x=>x.type==="web_service"||x.type==="private_service").slice(0,10)){
       const id=item.id,from=Date.now()-86400000,to=Date.now();
       const one=await Promise.allSettled(["cpu","memory","bandwidth","http"].map(metric=>safe("https://api.render.com/v1/metrics/"+metric+"?resource="+encodeURIComponent(id)+"&startTime="+from+"&endTime="+to,{headers:{Authorization:"Bearer "+env.RENDER_API_KEY,Accept:"application/json"}})));
       metrics.push({id,name:item.name,plan:item.serviceDetails?.plan||item.plan||"Unavailable",metrics:one.map((v,i)=>({type:["cpu","memory","bandwidth","http"][i],data:v.status==="fulfilled"?v.value:{error:v.reason?.message||"Unavailable"}}))});
      }
      add("Render","Workspace plan unavailable",rows.length+" services found","Recent service metrics requested for "+metrics.length+" services.","CONNECTED",{services:metrics});
     }catch(e){add("Render","Plan unavailable","Render API request failed",e.message,"ERROR");}
    }else add("Render","Plan unavailable","API key not configured","Add RENDER_API_KEY as a server-side secret with read-only workspace/service/metrics permissions.","NEEDS TOKEN");
    // GitHub public workflow run information; billing minutes require authenticated billing access.
    try{
     const ghHeaders={Accept:"application/vnd.github+json"};
     if(env.GITHUB_TOKEN)ghHeaders.Authorization="Bearer "+env.GITHUB_TOKEN;
     const runs=await safe("https://api.github.com/repos/clashofdonationmain-debug/Clash-of-Donations/actions/runs?per_page=20",{headers:ghHeaders});
     add("GitHub","Plan unavailable","Workflow runs retrieved",String(runs.total_count??runs.workflow_runs?.length??0)+" workflow runs found. Billing minutes/artifact storage require account billing permission.","CONNECTED",{workflow_runs:(runs.workflow_runs||[]).slice(0,10).map(x=>({name:x.name,status:x.status,conclusion:x.conclusion,created_at:x.created_at,updated_at:x.updated_at}))});
    }catch(e){
     const missingToken=!env.GITHUB_TOKEN;
     const forbidden=/HTTP 401|HTTP 403|rate limit|API rate limit/i.test(e.message||"");
     add("GitHub","Plan unavailable",missingToken&&forbidden?"Workflow API requires authenticated access":"Workflow API unavailable",missingToken&&forbidden?"GitHub returned 403 (often unauthenticated API rate limiting). Add GITHUB_TOKEN as a server-side secret with read-only Actions access.":e.message,missingToken&&forbidden?"NEEDS TOKEN":"ERROR");
    }
    // Public RDAP lookup for registration/expiry metadata.
    try{
     const rdap=await safe("https://rdap.verisign.com/com/v1/domain/clashofdonations.com",{headers:{Accept:"application/rdap+json"}});
     const events=rdap.events||[];
     add("Domain","Registrar record","RDAP record found","Registration and expiry events read from public registry data.","CONNECTED",{registrar:rdap.entities?.find(x=>(x.roles||[]).includes("registrar"))?.vcardArray?.[1]?.find(x=>x[0]==="fn")?.[3]||"Not listed",events:events.filter(x=>["registration","expiration","last changed"].includes(x.eventAction))});
    }catch(e){add("Domain","Registrar record","RDAP lookup unavailable",e.message,"PARTIAL");}
    return json({ok:true,checked_at,providers});
   }
   if(url.searchParams.get("backup")==="1"){
    const backup={format:"COD_BACKUP_V2",created_at:new Date().toISOString(),project:"clash-of-donations",tables:{},validation:{status:"in_progress",table_count:backupTables.length,row_counts:{},total_rows:0}};
    for(const [table,order,select] of backupTables){
     const result=await readAll(env,table,order,select);
     backup.tables[table]=result.rows;
     backup.validation.row_counts[table]=result.rows.length;
     backup.validation.total_rows+=result.rows.length;
     if(result.total!==result.rows.length)throw Error("Backup validation failed for "+table+": database count does not match exported rows.");
    }
    backup.validation.status="passed";
    backup.validation.completed_at=new Date().toISOString();
    await audit(env,user,"backup-export",{table_count:backupTables.length,total_rows:backup.validation.total_rows,row_counts:backup.validation.row_counts});
    return json({ok:true,backup});
   }
   const [clans,current,departed,sync,settings]=await Promise.all([
    read(env,"clans?select=tag,name,approved,removed_at,tracking_started_at"),
    readAll(env,"cod_current_members","clan_tag.asc,player_tag.asc","clan_tag,player_tag,donations,donations_received,donations_at_join,received_at_join,last_seen_at"),
    readAll(env,"cod_departed_members","id.asc","clan_tag,player_tag,donations_at_leave,received_at_leave,donations_at_join,received_at_join,left_at"),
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