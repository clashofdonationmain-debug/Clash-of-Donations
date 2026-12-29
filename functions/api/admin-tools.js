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
    const checked_at=new Date().toISOString(),providers=[];
    const errorText=value=>{if(value===null||value===undefined)return "";if(typeof value==="string")return value;if(typeof value==="number"||typeof value==="boolean")return String(value);if(Array.isArray(value))return value.map(errorText).filter(Boolean).join("; ");if(typeof value==="object"){const preferred=[value.message,value.detail,value.error_description,value.error,value.code].map(errorText).filter(Boolean);return preferred.length?preferred.join(" · "):JSON.stringify(value);}return String(value);};
    const safe=async(url,init={})=>{const r=await fetch(url,{...init,signal:AbortSignal.timeout(10000)});const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null;}catch{d={raw:raw.slice(0,500)};}if(!r.ok||d?.success===false){const apiErrors=Array.isArray(d?.errors)?d.errors.map(errorText).filter(Boolean).join("; "):"";throw Error(apiErrors||errorText(d?.message)||errorText(d?.error)||errorText(d?.raw)||("HTTP "+r.status));}return d;};
    const add=(name,plan,status,health,metrics=[],notes=[],details={})=>providers.push({name,plan,status,health,metrics,notes,details});
    const fmt=(value,unit)=>({value,unit});
    // Supabase: live database/storage measurements from a service-role-only SQL function.
    try{
     const r=await fetch(base(env)+"/rpc/cod_admin_infrastructure_stats",{method:"POST",headers:headers(env),body:"{}",signal:AbortSignal.timeout(10000)});
     const stats=await r.json().catch(()=>null);
     if(!r.ok||!stats)throw Error(stats?.message||("HTTP "+r.status));
     const dbUsed=Number(stats.database_bytes||0),dbLimit=Number(stats.database_limit_bytes||524288000);
     const storageUsed=Number(stats.storage_bytes||0),storageLimit=Number(stats.storage_limit_bytes||1073741824);
     const conn=Number(stats.active_connections||0),connLimit=Number(stats.max_connections||0);
     const pct=(u,l)=>l>0?Math.min(100,Math.round(u/l*100)):null;
     const metrics=[
      {label:"Database size",used:dbUsed,limit:dbLimit,remaining:Math.max(0,dbLimit-dbUsed),unit:"bytes",period:"Current",source:"Live PostgreSQL measurement"},
      {label:"Supabase Storage",used:storageUsed,limit:storageLimit,remaining:Math.max(0,storageLimit-storageUsed),unit:"bytes",period:"Current",source:"Live storage.objects metadata"},
      {label:"Database connections",used:conn,limit:connLimit,remaining:Math.max(0,connLimit-conn),unit:"connections",period:"Live now",source:"PostgreSQL pg_stat_activity"}
     ];
     const freeQuotas=[
      ["Uncached egress",5,"GB / month"],["Cached egress",5,"GB / month"],["Monthly active users",50000,"users / month"],
      ["Edge Function invocations",500000,"invocations / month"],["Realtime messages",2000000,"messages / month"],
      ["Realtime peak connections",200,"connections"]
     ];
     freeQuotas.forEach(([label,limit,unit])=>metrics.push({label,used:null,limit,remaining:null,unit,period:"Plan allowance",source:"Supabase Free plan quota; actual usage requires Management API analytics"}));
     add("Supabase","Free","Project ACTIVE_HEALTHY · PostgreSQL "+String(stats.database_name||"").trim(),"CONNECTED",metrics,[
      "Database size, Storage size and live DB connections are measured directly from this project.",
      "Egress, MAU, Edge Functions and Realtime show official plan allowances; actual usage is not guessed."
     ],{database_name:stats.database_name,measured_at:stats.measured_at,tables:stats.tables||[]});
    }catch(e){add("Supabase","Free","Project is connected, but live database metrics could not be read","PARTIAL",[],[e.message]);}
    // Supabase Prometheus Metrics API (Logs Read permission). This endpoint returns plain-text Prometheus exposition.
    if(env.SUPABASE_ACCESS_TOKEN){
     try{
      const r=await fetch("https://api.supabase.com/v1/projects/uadpeouexintxgaxathl/analytics/metrics",{headers:{Authorization:"Bearer "+env.SUPABASE_ACCESS_TOKEN,Accept:"text/plain"},signal:AbortSignal.timeout(10000)});
      const body=await r.text();
      if(!r.ok)throw Error("HTTP "+r.status+" · "+body.slice(0,220));
      const parsed=[];
      for(const line of body.split(/\r?\n/)){
       if(!line||line.startsWith("#"))continue;
       const match=line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|NaN|\+Inf|-Inf)(?:\s+\d+)?$/);
       if(match&&parsed.length<300)parsed.push({metric:match[1],value:match[2]});
      }
      const p=providers.find(x=>x.name==="Supabase");if(p){p.details.postgres_metrics=parsed;p.notes.push("Supabase Prometheus Metrics API returned "+parsed.length+" numeric Postgres series (Logs Read).");}
     }catch(e){const p=providers.find(x=>x.name==="Supabase");if(p)p.notes.push("Supabase Postgres Metrics API unavailable: "+e.message);}
    }
    // Supabase organization usage meters require organization-level billing/analytics access.
    if(env.SUPABASE_ACCESS_TOKEN){
     try{
      const now=new Date(),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
      const catalog=await safe("https://api.supabase.com/v2/public/usage-meter-catalog");
      const meters=Array.isArray(catalog.data)?catalog.data:[];
      const relevant=meters.filter(m=>["egress","functions","realtime","auth","storage"].includes(String(m.attributes?.service||""))&&m.attributes?.status==="active").slice(0,12);
      const p=providers.find(x=>x.name==="Supabase"),collected=[];
      const meterResults=await Promise.all(relevant.map(async meter=>{
       const q=new URLSearchParams({start_at:start.toISOString(),end_at:now.toISOString(),project_refs:"uadpeouexintxgaxathl"});
       try{
        const usage=await safe("https://api.supabase.com/v2/organizations/gdaivlhklkbbmekkyako/usage/meters/"+encodeURIComponent(meter.id)+"?"+q.toString(),{headers:{Authorization:"Bearer "+env.SUPABASE_ACCESS_TOKEN}});
        const attrs=usage.data?.attributes||{},summary=attrs.summary||{};
        const variants=Array.isArray(attrs.variants)?attrs.variants:[];
        const divisor=Number(meter.attributes.display_divisor)||1;
        return {id:meter.id,service:meter.attributes.service,display_name:meter.attributes.display_name,unit:meter.attributes.display_unit||meter.attributes.unit,quantity:(Number(summary.quantity)||0)/divisor,variants:variants.map(v=>({variant:v.variant,quantity:(Number(v.quantity)||0)/divisor}))};
       }catch(e){return {id:meter.id,error:String(e?.message||e?.error||JSON.stringify(e))};}
      }));
      const meterErrors=meterResults.filter(x=>x.error);
      meterResults.forEach(x=>{if(!x.error)collected.push(x);});
      if(meterErrors.length&&p){
       const denied=meterErrors.some(x=>/HTTP 401|HTTP 403|unauthorized|forbidden|permission|scope/i.test(x.error));
       p.notes.push(denied
        ?"Supabase organization usage meters denied access. The server-side SUPABASE_ACCESS_TOKEN must be scoped to this organization and include BOTH: (1) Billing Read OR Organization Admin Read, AND (2) Analytics Usage Read. Project-only scope is insufficient. Update the Pages secret SUPABASE_ACCESS_TOKEN after changing the token. No usage values were fabricated."
        :"Supabase live billing meter request failed: "+meterErrors.slice(0,3).map(x=>x.id+" — "+x.error).join(" | "));
      }
      if(p&&collected.length){
       p.details.usage_meters=collected;
       const addMeter=(tokens,quotaLabel,variant)=>{const m=collected.find(x=>tokens.some(t=>(x.id+" "+x.display_name).toLowerCase().includes(t)));if(!m)return;const v=variant?m.variants.find(x=>String(x.variant).toLowerCase()===variant):null;const used=v?v.quantity:m.quantity;const target=p.metrics.find(x=>x.label===quotaLabel);if(target){target.used=used;target.remaining=Math.max(0,Number(target.limit)-used);target.period="Current billing cycle · month to date";target.source="Live Supabase organization usage meter · "+m.id;target.unit=m.unit||target.unit;}else p.metrics.push({label:quotaLabel,used,limit:null,remaining:null,unit:m.unit||"units",period:"Current billing cycle · month to date",source:"Live Supabase organization usage meter · "+m.id});};
       addMeter(["egress"],"Uncached egress","uncached");
       addMeter(["egress"],"Cached egress","cached");
       addMeter(["mau","monthly_active_users"],"Monthly active users");
       addMeter(["edge_function","function_invocation"],"Edge Function invocations");
       addMeter(["realtime_message"],"Realtime messages");
       addMeter(["realtime_peak_connection"],"Realtime peak connections");
       p.notes.push("Live Supabase organization usage meters loaded for the current month.");
      }
     }catch(e){const p=providers.find(x=>x.name==="Supabase");if(p)p.notes.push("Supabase organization usage meters unavailable: "+e.message+" · This API requires organization-level Billing Read or Organization Admin Read plus Analytics Usage Read; project-only access may not be enough.");}
    }
    // Supabase Management API: extra organization-wide billing/analytics measurements.
    if(env.SUPABASE_ACCESS_TOKEN){
     try{
      const counts=await safe("https://api.supabase.com/v1/projects/uadpeouexintxgaxathl/analytics/endpoints/usage.api-counts?interval=1day",{headers:{Authorization:"Bearer "+env.SUPABASE_ACCESS_TOKEN}});
      const buckets=Array.isArray(counts.result)?counts.result:[];
      const countMetric=(key,label)=>({label,used:buckets.reduce((sum,row)=>sum+(Number(row?.[key])||0),0),limit:null,remaining:null,unit:"requests",period:"Last 24 hours · Supabase Analytics",source:"Live Supabase Management API usage.api-counts"});
      const p=providers.find(x=>x.name==="Supabase");if(p){
       p.metrics.push(countMetric("total_auth_requests","Supabase Auth API requests"));
       p.metrics.push(countMetric("total_rest_requests","Supabase REST API requests"));
       p.metrics.push(countMetric("total_realtime_requests","Supabase Realtime API requests"));
       p.metrics.push(countMetric("total_storage_requests","Supabase Storage API requests"));
       p.details.api_counts=buckets;
       p.notes.push("Live Auth, REST, Realtime and Storage API request counts loaded from Supabase Management API.");
      }
     }catch(e){const p=providers.find(x=>x.name==="Supabase");if(p)p.notes.push("Management API analytics unavailable: "+e.message);}
    }else{const p=providers.find(x=>x.name==="Supabase");if(p)p.notes.push("For live egress, MAU and API request usage, add SUPABASE_ACCESS_TOKEN with read-only project analytics permission.");}
    // Cloudflare: read actual Workers inventory and account observability plan/limit.
    if(env.CLOUDFLARE_API_TOKEN&&env.CLOUDFLARE_ACCOUNT_ID){
     const cfHeaders={Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"};
     const metrics=[],notes=[],details={};
     let plan="Plan unavailable",health="PARTIAL",status="Cloudflare account connected";
     try{
      const [scriptsResult,limitResult]=await Promise.allSettled([
       safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts",{headers:cfHeaders}),
       safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/observability/usage/limit",{headers:cfHeaders})
      ]);
      let workers=[],lim={},hasScripts=scriptsResult.status==="fulfilled",hasLimit=limitResult.status==="fulfilled";
      if(hasScripts)workers=Array.isArray(scriptsResult.value.result)?scriptsResult.value.result:[];
      else notes.push("Workers inventory unavailable: "+scriptsResult.reason.message);
      if(hasLimit)lim=limitResult.value.result||{};
      else notes.push("Live Observability limit endpoint unavailable: "+String(limitResult.reason?.message||limitResult.reason)+" · CLOUDFLARE_API_TOKEN needs Account-level Observability Read OR Workers Observability Read (Cloudflare also accepts Workers Metadata Read-Only for this endpoint). Update the Pages secret; the published Free-plan allowance is only a reference.");
      if(hasLimit&&lim.plan)plan="Workers "+String(lim.plan).toUpperCase();
      else plan="Cloudflare Workers · plan details partial";
      const accountPlan=hasLimit?String(lim.plan||"unknown"):"free";
      const freeFallback=!hasLimit;
      if(hasScripts){
       metrics.push({label:"Worker scripts",used:workers.length,limit:accountPlan==="free"?100:null,remaining:accountPlan==="free"?Math.max(0,100-workers.length):null,unit:"Workers",period:"Account",source:freeFallback?"Cloudflare Free plan allowance · account plan last verified 28 Dec 2026":"Live Cloudflare Workers inventory + plan allowance"});
       details.workers=workers.map(w=>({name:w.id,usage_model:w.usage_model,created_on:w.created_on,modified_on:w.modified_on,observability:w.observability||null}));
      }
      if(hasLimit){
       const logDaily=Number(lim.limit?.daily||0),limitUnit=String(lim.limit?.unit||"events");
       if(logDaily)metrics.push({label:"Observability data limit",used:null,limit:logDaily,remaining:null,unit:limitUnit==="bytes"?"bytes / day":"events / day",period:"Daily · resets 00:00 UTC",source:"Live Cloudflare account usage limit"});
      }else{
       metrics.push({label:"Observability data limit",used:null,limit:500000000,remaining:null,unit:"bytes / day",period:"Daily",source:"Cloudflare Free account limit · last verified 28 Dec 2026; live endpoint permission error"});
      }
      if(accountPlan==="free"){
       metrics.push({label:"Workers requests",used:null,limit:100000,remaining:null,unit:"requests / day",period:"Daily · resets 00:00 UTC",source:freeFallback?"Cloudflare Workers Free plan allowance · account plan last verified 28 Dec 2026":"Cloudflare Workers Free plan; request usage requires billing/usage permission"});
       metrics.push({label:"CPU time per invocation",used:null,limit:10,remaining:null,unit:"milliseconds",period:"Per request",source:"Cloudflare Workers Free plan limit"});
       metrics.push({label:"Memory per invocation",used:null,limit:128,remaining:null,unit:"MB",period:"Per request",source:"Cloudflare Workers Free plan limit"});
       metrics.push({label:"Subrequests per invocation",used:null,limit:50,remaining:null,unit:"subrequests",period:"Per request",source:"Cloudflare Workers Free plan limit"});
      }else{
       metrics.push({label:"CPU time per invocation",used:null,limit:300000,remaining:null,unit:"milliseconds",period:"Per request",source:"Cloudflare Workers paid plan maximum"});
      }
      if(hasLimit)details.observability_limit=lim;
      else details.observability_limit={plan:"free",status:"live limit endpoint unavailable; published account allowance shown",limit:{unit:"bytes",daily:500000000}};
      health=hasScripts&&hasLimit?"CONNECTED":(hasScripts||hasLimit?"PARTIAL":"ERROR");
      status=hasScripts?workers.length+" Worker scripts found"+(hasLimit?" · observability "+String(lim.status||"status unavailable"):" · observability limit unavailable"):"Cloudflare account API could not read Worker inventory";
      notes.push("Request totals are obtained from Cloudflare Analytics GraphQL, not sampled Observability logs.");
     }catch(e){notes.push("Cloudflare account API could not return inventory/limits: "+e.message);health="ERROR";status="Cloudflare API request failed";}
     // Workers request totals from Cloudflare Analytics GraphQL (not sampled Observability logs).
     try{
      const now=new Date(),dayStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
      const query="query { viewer { accounts(filter:{accountTag:"+JSON.stringify(env.CLOUDFLARE_ACCOUNT_ID)+"}) { workersInvocationsAdaptive(limit:100, filter:{datetime_geq:"+JSON.stringify(dayStart.toISOString())+", datetime_lt:"+JSON.stringify(now.toISOString())+"}) { dimensions { scriptName } sum { requests errors subrequests cpuTimeUs } } } } }";
      const graph=await safe("https://api.cloudflare.com/client/v4/graphql",{method:"POST",headers:{...cfHeaders,"Content-Type":"application/json"},body:JSON.stringify({query})});
      if(Array.isArray(graph.errors)&&graph.errors.length)throw Error(graph.errors.map(x=>x.message).join("; "));
      const rows=graph.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive||[];
      const total=key=>rows.reduce((n,row)=>n+(Number(row?.sum?.[key])||0),0);
      const requests=total("requests"),errors=total("errors"),subrequests=total("subrequests"),cpuUs=total("cpuTimeUs");
      const requestMetric=metrics.find(x=>x.label==="Workers requests");
      if(requestMetric){requestMetric.used=requests;requestMetric.remaining=Number.isFinite(Number(requestMetric.limit))&&Number(requestMetric.limit)>0?Math.max(0,Number(requestMetric.limit)-requests):null;requestMetric.period="UTC calendar day";requestMetric.source="Live Cloudflare Analytics GraphQL · Workers invocations";}
      else metrics.push({label:"Workers requests",used:requests,limit:null,remaining:null,unit:"requests",period:"UTC calendar day",source:"Live Cloudflare Analytics GraphQL · Workers invocations"});
      metrics.push({label:"Workers invocation errors",used:errors,limit:null,remaining:null,unit:"errors",period:"UTC calendar day",source:"Live Cloudflare Analytics GraphQL"});
      metrics.push({label:"Workers subrequests",used:subrequests,limit:null,remaining:null,unit:"subrequests",period:"UTC calendar day",source:"Live Cloudflare Analytics GraphQL"});
      metrics.push({label:"Workers CPU time",used:cpuUs/1000000,limit:null,remaining:null,unit:"seconds",period:"UTC calendar day",source:"Live Cloudflare Analytics GraphQL · summed CPU time"});
      const avgCpuMetric=metrics.find(x=>x.label==="CPU time per invocation");
      if(avgCpuMetric&&requests>0){avgCpuMetric.used=cpuUs/requests/1000;avgCpuMetric.remaining=Math.max(0,Number(avgCpuMetric.limit)-avgCpuMetric.used);avgCpuMetric.period="Average per invocation · UTC calendar day";avgCpuMetric.source="Derived from live aggregate CPU time ÷ requests; average, not maximum or percentile";}
      const avgSubMetric=metrics.find(x=>x.label==="Subrequests per invocation");
      if(avgSubMetric&&requests>0){avgSubMetric.used=subrequests/requests;avgSubMetric.remaining=Math.max(0,Number(avgSubMetric.limit)-avgSubMetric.used);avgSubMetric.period="Average per invocation · UTC calendar day";avgSubMetric.source="Derived from live aggregate subrequests ÷ requests; average, not maximum";}
      details.workers_usage=rows.map(row=>({script:row.dimensions?.scriptName||"unknown",requests:Number(row.sum?.requests)||0,errors:Number(row.sum?.errors)||0,subrequests:Number(row.sum?.subrequests)||0,cpu_time_us:Number(row.sum?.cpuTimeUs)||0}));
      notes.push("Live Workers request/error/subrequest/CPU totals loaded from Analytics GraphQL for the current UTC day; these totals do not depend on sampled log retention.");
     }catch(e){notes.push("Workers Analytics GraphQL usage unavailable: "+e.message);}
     try{
      const pages=await safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/pages/projects",{headers:cfHeaders});
      const projects=Array.isArray(pages.result)?pages.result:[];
      metrics.push({label:"Cloudflare Pages projects",used:projects.length,limit:null,remaining:null,unit:"projects",period:"Account inventory",source:"Live Cloudflare Pages project inventory"});
      details.pages_projects=projects.map(project=>({name:project.name,subdomain:project.subdomain,production_branch:project.production_branch,latest_deployment:project.latest_deployment?.created_on||null}));
      notes.push("Cloudflare Pages project inventory loaded; Pages request analytics are not reported as Workers requests.");
     }catch(e){notes.push("Pages project inventory unavailable: "+e.message);}
     try{
      const since=new Date(Date.now()-86400000).toISOString(),until=new Date().toISOString();
      const usage=await safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/billing/usage?metrics=workersRequests,workersKVReads&since="+encodeURIComponent(since)+"&until="+encodeURIComponent(until)+"&time_delta=day&limit=3",{headers:cfHeaders});
      const usageRows=Array.isArray(usage.result)?usage.result:[];
      details.billing_usage=usageRows;
      if(usageRows.length){
       const sumMetric=key=>usageRows.reduce((sum,row)=>sum+(Number(row?.[key])||0),0);
       const req=sumMetric("workersRequests"),kv=sumMetric("workersKVReads");
       const reqMetric=metrics.find(x=>x.label==="Workers requests");
       if(reqMetric){reqMetric.used=req;reqMetric.remaining=Number.isFinite(Number(reqMetric.limit))&&Number(reqMetric.limit)>0?Math.max(0,Number(reqMetric.limit)-req):null;reqMetric.source="Live Cloudflare Billing API · last 24 hours";}
       else metrics.push({label:"Workers requests",used:req,limit:null,remaining:null,unit:"requests",period:"Last 24 hours",source:"Live Cloudflare Billing API"});
       metrics.push({label:"Workers KV reads",used:kv,limit:null,remaining:null,unit:"reads",period:"Last 24 hours",source:"Live Cloudflare Billing API"});
       notes.push("Live Workers request and KV-read counts loaded from Billing API.");
      }else notes.push("Billing API returned no usage rows for the last 24 hours.");
     }catch(e){notes.push("Billing usage needs Cloudflare Billing Read permission: "+e.message);}
     try{
      const from=Date.now()-86400000,to=Date.now();
      const obs=await safe("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/workers/observability/usage?from="+from+"&to="+to+"&tz=Asia%2FKolkata",{headers:cfHeaders});
      const events=Number(obs.result?.events),eventBytes=(Array.isArray(obs.result?.breakdown)?obs.result.breakdown:[]).reduce((sum,row)=>sum+(Number(row?.eventSize)||0),0);
      if(Number.isFinite(events)){
       const obsLimit=metrics.find(x=>x.label==="Observability data limit");
       const sizeLimit=obsLimit&&String(obsLimit.unit).startsWith("bytes")?Number(obsLimit.limit):null;
       metrics.push({label:"Worker Observability events",used:events,limit:null,remaining:null,unit:"events",period:"Last 24 hours · Asia/Kolkata",source:"Live Cloudflare Workers Observability API"});
       if(eventBytes>0)metrics.push({label:"Worker Observability ingested data",used:eventBytes,limit:sizeLimit,remaining:sizeLimit?Math.max(0,sizeLimit-eventBytes):null,unit:"bytes",period:"Last 24 hours · Asia/Kolkata",source:"Sum of live eventSize values from Cloudflare Observability breakdown"});
       details.observability_usage=obs.result;
       notes.push("Live Worker Observability event counts and event-size totals loaded.");
      }else notes.push("Observability usage endpoint returned no event count.");
     }catch(e){notes.push("Worker Observability event count unavailable: "+e.message);}
     add("Cloudflare",plan,status,health,metrics,notes,details);
    }else add("Cloudflare","Workers Free plan limits","Website API token is not configured","NEEDS TOKEN",[
     {label:"Workers requests",used:null,limit:100000,remaining:null,unit:"requests / day",period:"Daily · resets 00:00 UTC",source:"Published Cloudflare Workers Free plan allowance"},
     {label:"Worker scripts",used:null,limit:100,remaining:null,unit:"Workers",period:"Account",source:"Published Cloudflare Workers Free plan allowance"},
     {label:"CPU time per invocation",used:null,limit:10,remaining:null,unit:"milliseconds",period:"Per request",source:"Published Cloudflare Workers Free plan allowance"},
     {label:"Memory per invocation",used:null,limit:128,remaining:null,unit:"MB",period:"Per request",source:"Published Cloudflare Workers Free plan allowance"},
     {label:"Subrequests per invocation",used:null,limit:50,remaining:null,unit:"subrequests",period:"Per request",source:"Published Cloudflare Workers Free plan allowance"},
     {label:"Observability data limit",used:null,limit:500000000,remaining:null,unit:"bytes / day",period:"Daily",source:"Cloudflare account limit last verified 28 Dec 2026"}
    ],["Add CLOUDFLARE_API_TOKEN as a server-side Pages secret with Workers Scripts Read and Observability Read. Billing Read is needed for actual request usage."]);
    // Other providers are shown explicitly as not connected instead of rendering raw/ambiguous JSON.
    add("Render","Not connected","No Render API key configured","NEEDS TOKEN",[],["Render is not required for the current Cloudflare Pages deployment."]);
    add("GitHub","Repository connected","Actions billing usage not connected","PARTIAL",[],["Workflow status is available publicly; billing usage needs a read-only GitHub token."]);
    add("Domain","clashofdonations.com","Domain metadata is not a hosting quota","INFO",[],["Registrar renewal details are separate from Cloudflare DNS/Pages."]);
    return json({ok:true,checked_at,providers,display_version:2});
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