const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const PUBLISHABLE_KEY="sb_publishable_1PZBuUM8l50Kvr4MCZG5Jg_AG2v911a";
const ADMIN_EMAIL="reetamkhan888@gmail.com";
const base=env=>env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
async function adminUser(request,env){
 const token=(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token||!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)throw new Error("Admin authentication is not configured.");
 const r=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:PUBLISHABLE_KEY,Authorization:"Bearer "+token}});
 if(!r.ok)throw new Error("Your admin session is invalid or expired. Sign in again.");
 const user=await r.json();
 if(String(user.email||"").toLowerCase()!==ADMIN_EMAIL)throw new Error("This email is not authorized for COD Admin.");
 return user;
}
function headers(env,extra={}){const k=env.SUPABASE_SERVICE_ROLE_KEY;return {apikey:k,Authorization:"Bearer "+k,"Content-Type":"application/json",...extra};}
async function rest(env,path,options={}){const r=await fetch(base(env)+"/"+path,{...options,headers:headers(env,options.headers||{})});const t=await r.text();let d;try{d=t?JSON.parse(t):null}catch{d=t}if(!r.ok)throw new Error(typeof d==="string"?d:(d?.message||"Database operation failed."));return d;}
async function rpc(env,name,args){return rest(env,"rpc/"+name,{method:"POST",body:JSON.stringify(args)});}
export async function onRequest({request,env}){
 try{
  const user=await adminUser(request,env);
  if(request.method==="GET"){
   const [requests,removals,clans]=await Promise.all([
    rest(env,"clan_requests?status=eq.pending&select=id,tag,leader_player_tag,requested_at&order=requested_at.asc"),
    rest(env,"clan_removal_requests?status=eq.pending&select=id,tag,leader_player_tag,requested_at&order=requested_at.asc"),
    rest(env,"clans?select=tag,name,approved,category&order=name.asc")
   ]);
   return json({ok:true,requests,removals,clans});
  }
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405);
  const b=await request.json(),action=String(b.action||""),admin=user.email;
  if(action==="approve"){
   const id=Number(b.request_id),category=String(b.category||"");
   if(!Number.isSafeInteger(id)||id<1||!["ac","fair","private"].includes(category))throw new Error("Invalid request or clan category.");
   const pending=await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending&select=tag,leader_player_tag");
   if(!pending.length)throw new Error("Pending join request not found or already reviewed.");
   if(!env.COC_API_TOKEN)throw new Error("Official Clash of Clans API token is not configured.");
   const req=pending[0],cr=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(req.tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!cr.ok)throw new Error("Official Clash of Clans API could not verify clan details (HTTP "+cr.status+").");
   const clan=await cr.json(),leader=(clan.memberList||[]).find(m=>String(m.tag||"").toUpperCase()===String(req.leader_player_tag).toUpperCase()&&m.role==="leader");
   if(!leader)throw new Error("The requester is no longer the current clan leader.");
   const result=await rpc(env,"cod_approve_clan_request",{p_request_id:id,p_admin_id:admin,p_clan_name:clan.name||req.tag,p_leader_name:leader.name||"",p_description:clan.description||"",p_category:category});
   return json({ok:true,result});
  }
  if(action==="reject"){
   const id=Number(b.request_id);if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid request ID.");
   const rows=await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending&select=id");
   if(!rows.length)throw new Error("Pending request not found or already reviewed.");
   await rest(env,"clan_requests?id=eq."+id+"&status=eq.pending",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"rejected",reviewed_at:new Date().toISOString(),reviewed_by:admin})});
   return json({ok:true});
  }
  if(action==="remove-approve"||action==="remove-reject"){
   const id=Number(b.request_id);if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid removal request ID.");
   const result=await rpc(env,"cod_review_clan_removal",{p_request_id:id,p_decision:action==="remove-approve"?"approve":"reject",p_admin_id:admin});
   return json({ok:true,result});
  }
  if(action==="category"){
   const tag=String(b.tag||"").toUpperCase(),category=String(b.category||"");
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)||!["ac","fair","private"].includes(category))throw new Error("Invalid clan tag or category.");
   const rows=await rest("".replace("",env),"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag");
   if(!rows.length)throw new Error("Clan not found.");
   await rest(env,"clans?tag=eq."+encodeURIComponent(tag),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({category})});
   return json({ok:true});
  }
  if(action==="hide"||action==="restore"){
   const tag=String(b.tag||"").toUpperCase();if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag))throw new Error("Invalid clan tag.");
   const rows=await rest(env,"clans?tag=eq."+encodeURIComponent(tag)+"&select=tag");if(!rows.length)throw new Error("Clan not found.");
   await rest(env,"clans?tag=eq."+encodeURIComponent(tag),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(action==="hide"?{approved:false,tracking_started_at:null}:{approved:true,tracking_started_at:new Date().toISOString()})});
   return json({ok:true});
  }
  throw new Error("Unknown admin action.");
 }catch(e){return json({ok:false,error:e.message||"Admin operation failed."},401);}
}