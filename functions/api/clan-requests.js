// Official leader verification for COD clan join and removal requests.
// Leader API tokens are sent only to Supercell's verification endpoint and never stored.
// RoyaleAPI proxy provides a stable Supercell API egress IP for dynamic-IP hosting.
const API_BASE="https://cocproxy.royaleapi.dev/v1";
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function apiError(response, resource){
  let raw="";
  try{raw=await response.text()}catch{}
  let detail={};
  try{detail=raw?JSON.parse(raw):{}}catch{}
  const reason=String(detail.reason||detail.message||detail.error_description||detail.error||raw||"").replace(/\s+/g," ").slice(0,240);
  if(response.status===401)return new Error("Supercell/Proxy rejected the COD Developer API key (HTTP 401). The COC_API_TOKEN secret may be invalid, expired, or not the key allowlisted for the proxy.");
  if(response.status===403){
    const ipMatch=reason.match(/(?:IP|ip address)[^0-9]*([0-9]{1,3}(?:\.[0-9]{1,3}){3})/i);
    if(/invalidIp|invalid ip|ip.*not.*allow|not.*whitelist/i.test(reason))
      return new Error("Supercell rejected the request source IP (HTTP 403). Confirm the active COC_API_TOKEN is from the key allowlisting 45.79.218.79. Proxy response: "+reason);
    return new Error("Proxy/Supercell denied the request (HTTP 403). Confirm COC_API_TOKEN is the newly created key with Allowed IP 45.79.218.79. "+(ipMatch?"Detected IP: "+ipMatch[1]+". ":"")+"Response: "+(reason||"No response details returned."));
  }
  if(response.status===404)return new Error(resource+" was not found in the official game API (HTTP 404). Check the tag. "+reason);
  if(response.status===429)return new Error("Proxy/Supercell rate limit reached (HTTP 429). Wait before trying again. "+reason);
  if(response.status>=500)return new Error("Proxy/Supercell API is temporarily unavailable (HTTP "+response.status+"). "+reason);
  return new Error("Supercell "+resource+" lookup failed (HTTP "+response.status+"). "+reason);
}
function checkClanEligibility(clan){
  const level=Number(clan?.clanLevel||0);
  const members=Array.isArray(clan?.memberList)?clan.memberList:[];
  const totalDonations=members.reduce((sum,member)=>sum+Math.max(0,Number(member?.donations)||0),0);
  // Both conditions are mandatory: Clan Level >= 10 AND current member donations >= 100,000.
  const eligible=level>=10&&totalDonations>=100000;
  if(!eligible){
    if(level<10)throw new Error("Clan Level 10 or higher is required. This clan is Level "+(level||"unknown")+".");
    throw new Error("At least 100,000 total donations are required across current clan members. Current total: "+totalDonations.toLocaleString("en-IN")+".");
  }
  return {level,totalDonations};
}
async function verifyLeader(env,tag,leaderTag,leaderApiToken,requireEligibility=false){
  if(!env.COC_API_TOKEN)throw new Error("COD official Clash of Clans Developer API token is not configured in Cloudflare.");
  if(!leaderApiToken||leaderApiToken.length>200)throw new Error("Enter the leader API token from in-game Settings.");
  const headers={Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"};
  const [cr,pr]=await Promise.all([
    fetch(API_BASE+"/clans/"+encodeURIComponent(tag),{headers,signal:AbortSignal.timeout(12000)}),
    fetch(API_BASE+"/players/"+encodeURIComponent(leaderTag),{headers,signal:AbortSignal.timeout(12000)})
  ]);
  if(!cr.ok)throw await apiError(cr,"Clan");
  if(!pr.ok)throw await apiError(pr,"Leader player");
  const [clan,player]=await Promise.all([cr.json(),pr.json()]);
  if(requireEligibility)checkClanEligibility(clan);
  const current=String(clan?.memberList?.find(m=>m.role==="leader")?.tag||clan?.leader?.tag||"").toUpperCase();
  if(current!==leaderTag)throw new Error("This player is not the current clan leader.");
  if(String(player?.tag||"").toUpperCase()!==leaderTag)throw new Error("Leader player details do not match.");
  const vr=await fetch(API_BASE+"/players/"+encodeURIComponent(leaderTag)+"/verifytoken",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({token:leaderApiToken}),signal:AbortSignal.timeout(12000)});
  if(!vr.ok)throw await apiError(vr,"Leader token verification");
  const vd=await vr.json();if(vd.status!=="ok")throw new Error("Supercell could not verify this player token.");
  return clan;
}
async function signReceipt(env,tag,leader){
  const payload=btoa(JSON.stringify({tag,leader,exp:Date.now()+300000})).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.COC_API_TOKEN),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload)));
  let bin="";for(const v of sig)bin+=String.fromCharCode(v);
  return payload+"."+btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function verifyReceipt(env,receipt,tag,leader){
  try{
    const [payload,signature]=String(receipt||"").split(".");
    if(!payload||!signature)return false;
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.COC_API_TOKEN),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const decode=v=>{const padded=v.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-v.length%4)%4);return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));};
    if(!await crypto.subtle.verify("HMAC",key,decode(signature),new TextEncoder().encode(payload)))return false;
    const data=JSON.parse(new TextDecoder().decode(decode(payload)));
    return data.tag===tag&&data.leader===leader&&data.exp>Date.now();
  }catch{return false}
}
async function getCurrentClan(env,tag,leaderTag){
  const headers={Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"};
  const [cr,pr]=await Promise.all([
    fetch(API_BASE+"/clans/"+encodeURIComponent(tag),{headers,signal:AbortSignal.timeout(12000)}),
    fetch(API_BASE+"/players/"+encodeURIComponent(leaderTag),{headers,signal:AbortSignal.timeout(12000)})
  ]);
  if(!cr.ok)throw await apiError(cr,"Clan");
  if(!pr.ok)throw await apiError(pr,"Leader player");
  const [clan,player]=await Promise.all([cr.json(),pr.json()]);
  checkClanEligibility(clan);
  const current=String(clan?.memberList?.find(m=>m.role==="leader")?.tag||clan?.leader?.tag||"").toUpperCase();
  if(current!==leaderTag)throw new Error("This player is not the current clan leader.");
  if(String(player?.tag||"").toUpperCase()!==leaderTag)throw new Error("Leader player details do not match.");
  return clan;
}
export async function onRequest({request,env}){
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed"},405);
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"COD request database is not configured."},503);
  let b;try{b=await request.json()}catch{return json({ok:false,error:"Invalid request body."},400)}
  const tag=String(b.tag||"").trim().toUpperCase(),leader=String(b.leader_player_tag||"").trim().toUpperCase(),token=String(b.leader_api_token||"").trim(),action=String(b.action||""),category=String(b.category||"");
  const valid=/^#[0289PYLQGRJCUV]{3,15}$/;
  if(!valid.test(tag)||!valid.test(leader))return json({ok:false,error:"Enter valid clan and leader player tags."},400);
  if((action==="verify"||action==="verify-remove")&&!token)return json({ok:false,error:"Leader API token is required."},400);
  try{
    let clan;
    if(action==="verify"||action==="verify-remove"){
      clan=await verifyLeader(env,tag,leader,token,action==="verify");
      return json({ok:true,message:"Official leader and player token verification successful.",verification_token:await signReceipt(env,tag,leader)});
    }
    if(!await verifyReceipt(env,b.verification_token,tag,leader))
      return json({ok:false,error:"Verification expired or missing. Please verify the player token again."},400);
    // The short-lived signed receipt is issued only after Supercell confirms the
    // current clan leader, player details, and in-game token. Avoid repeating
    // the same external lookups during submit; admin approval rechecks leadership.
    const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY;
    const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"return=representation"};
    if(action==="submit"){
      if(!["ac","fair","private"].includes(category))return json({ok:false,error:"Choose AC Clan, Fair Play Clan or Private Clan."},400);
      // Recheck official level and live member donation total at final submission.
      await getCurrentClan(env,tag,leader);
      const res=await fetch(base+"/clan_requests",{method:"POST",headers,body:JSON.stringify({tag,leader_player_tag:leader,category,status:"pending"}),signal:AbortSignal.timeout(12000)});
      if(!res.ok){let detail="";try{const failure=await res.json();detail=failure.message||failure.details||failure.hint||failure.code||"";}catch{}return json({ok:false,error:"Database rejected the clan request (HTTP "+res.status+"). "+(detail||"Check the clan_requests table and Cloudflare Supabase environment.")},502);}
      const rows=await res.json(),id=rows?.[0]?.id;
      if(!id)return json({ok:false,error:"Database did not confirm a saved request. Please refresh Admin Panel before retrying."},502);
      return json({ok:true,request_id:id,message:"Clan request saved successfully. It is now available in COD Admin Panel."});
    }
    if(action==="remove"){
      const check=await fetch(base+"/clans?tag=eq."+encodeURIComponent(tag)+"&approved=eq.true&select=tag,name&limit=1",{headers});
      if(!check.ok)return json({ok:false,error:"Could not check the approved clan record."},502);
      const found=await check.json();if(!found.length)return json({ok:false,error:"This clan is not currently in the approved COD leaderboard."},404);
      const ins=await fetch(base+"/clan_removal_requests",{method:"POST",headers,body:JSON.stringify({tag,leader_player_tag:leader,status:"pending"})});
      if(!ins.ok)return json({ok:false,error:"Could not save removal request. The removal database migration may not be applied yet."},502);
      const rows=await ins.json(),id=rows?.[0]?.id;
      return json({ok:true,message:"Verified clan removal request saved for review in the upcoming COD Admin App. The clan stays listed until admin review."});
    }
    return json({ok:false,error:"Unknown request action."},400);
  }catch(e){return json({ok:false,error:e.message||"Official API verification failed."},400)}
}