// Clan registration requires live verification against the official Clash of Clans API.
// The leader's in-game API token is used only for verification and is never stored or sent to Telegram.
const API_BASE = "https://api.clashofclans.com/v1";
const json = (body, status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function verifyLeader(env, tag, leaderTag, leaderApiToken) {
  if (!env.COC_API_TOKEN) throw new Error("COD official Clash of Clans API connection is not configured yet.");
  if (!leaderApiToken || leaderApiToken.length > 200) throw new Error("Enter the leader API token from the in-game Settings.");
  const headers = { "Authorization": "Bearer " + env.COC_API_TOKEN, "Accept":"application/json" };
  const [clanRes, playerRes] = await Promise.all([
    fetch(API_BASE + "/clans/" + encodeURIComponent(tag), {headers}),
    fetch(API_BASE + "/players/" + encodeURIComponent(leaderTag), {headers})
  ]);
  if (!clanRes.ok) throw new Error(clanRes.status===404 ? "Clan tag not found in the official game API." : "Could not verify clan details with Supercell.");
  if (!playerRes.ok) throw new Error(playerRes.status===404 ? "Leader player tag not found in the official game API." : "Could not verify leader details with Supercell.");
  const [clan, player] = await Promise.all([clanRes.json(),playerRes.json()]);
  const currentLeaderTag = String(clan?.memberList?.find(m=>m.role==="leader")?.tag || clan?.leader?.tag || "").toUpperCase();
  if (currentLeaderTag !== leaderTag) throw new Error("The submitted player tag is not the current leader of this clan.");
  if (!player?.tag || String(player.tag).toUpperCase() !== leaderTag) throw new Error("Leader player details do not match.");
  const verifyRes = await fetch(API_BASE + "/players/" + encodeURIComponent(leaderTag) + "/verifytoken", {
    method:"POST", headers:{...headers,"Content-Type":"application/json"},
    body:JSON.stringify({token:leaderApiToken})
  });
  if (!verifyRes.ok) throw new Error(verifyRes.status===403 ? "Supercell rejected this API token. Copy the current token from the leader's in-game Settings." : "Supercell token verification is temporarily unavailable.");
  const result = await verifyRes.json();
  if (result.status !== "ok") throw new Error("Supercell could not verify this player token.");
  return { clan, player };
}
export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ok:false,error:"Method not allowed"},405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ok:false,error:"COD clan request database is not configured yet."},503);
  let body;
  try { body=await request.json(); } catch { return json({ok:false,error:"Invalid request body."},400); }
  const tag=String(body.tag||"").trim().toUpperCase();
  const leaderTag=String(body.leader_player_tag||"").trim().toUpperCase();
  const leaderApiToken=String(body.leader_api_token||"").trim();
  const validTag=/^#[0289PYLQGRJCUV]{3,15}$/;
  if(!validTag.test(tag)||!validTag.test(leaderTag)) return json({ok:false,error:"Enter valid Clash of Clans clan and leader player tags."},400);
  if(!leaderApiToken) return json({ok:false,error:"Leader API token is required."},400);
  try {
    const {clan}=await verifyLeader(env,tag,leaderTag,leaderApiToken);
    if(body.action==="verify") return json({ok:true,message:"Official API token verified. You can now submit the clan request."});
    if(body.action!=="submit") return json({ok:false,error:"Unknown request action."},400);
    const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
    const headers={"apikey":env.SUPABASE_SERVICE_ROLE_KEY,"Authorization":"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json","Prefer":"return=representation"};
    const insert=await fetch(base+"/clan_requests",{method:"POST",headers,body:JSON.stringify({tag,leader_player_tag:leaderTag,status:"pending"})});
    if(!insert.ok) return json({ok:false,error:"Could not save the verified request. Check the COD database setup."},502);
    const rows=await insert.json();
    const id=rows?.[0]?.id;
    if(env.TELEGRAM_BOT_TOKEN&&env.COD_ADMIN_CHAT_ID&&id){
      await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({chat_id:env.COD_ADMIN_CHAT_ID,text:"New VERIFIED COD clan join request\nClan: "+String(clan.name||tag)+" ("+tag+")\nCurrent leader: "+leaderTag+"\nRequest #"+id,reply_markup:{inline_keyboard:[[{text:"Approve",callback_data:"clan:approve:"+id},{text:"Reject",callback_data:"clan:reject:"+id}]]}})
      });
    }
    return json({ok:true,message:"Official API verification passed. Clan request submitted for admin approval."});
  } catch(error) {
    return json({ok:false,error:error.message||"Official API verification failed."},400);
  }
}