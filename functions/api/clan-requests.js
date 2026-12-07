// Public clan join-request endpoint. All writes and admin notifications stay server-side.
export async function onRequest({ request, env }) {
  if (request.method !== "POST") return Response.json({ ok:false, error:"Method not allowed" }, {status:405});
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ok:false,error:"Clan request service is not configured yet."},{status:503});
  }
  let body;
  try { body=await request.json(); } catch { return Response.json({ok:false,error:"Invalid JSON"},{status:400}); }
  const tag=String(body.tag||"").trim().toUpperCase();
  const leaderTag=String(body.leader_player_tag||"").trim().toUpperCase();
  const validTag=/^#[0289PYLQGRJCUV]{3,15}$/;
  if(!validTag.test(tag)||!validTag.test(leaderTag)) return Response.json({ok:false,error:"Enter valid Clash of Clans clan and leader player tags."},{status:400});
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
  const headers={"apikey":env.SUPABASE_SERVICE_ROLE_KEY,"Authorization":"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json","Prefer":"return=representation"};
  const insert=await fetch(base+"/clan_requests",{method:"POST",headers,body:JSON.stringify({tag,leader_player_tag:leaderTag,status:"pending"})});
  if(!insert.ok) return Response.json({ok:false,error:"Could not save request. Check the COD database setup."},{status:502});
  const rows=await insert.json();
  const id=rows?.[0]?.id;
  if(env.TELEGRAM_BOT_TOKEN&&env.COD_ADMIN_CHAT_ID&&id){
    await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({chat_id:env.COD_ADMIN_CHAT_ID,text:"New COD clan join request\nClan tag: "+tag+"\nLeader player tag: "+leaderTag+"\nRequest #"+id,reply_markup:{inline_keyboard:[[{text:"Approve",callback_data:"clan:approve:"+id},{text:"Reject",callback_data:"clan:reject:"+id}]]}})
    });
  }
  return Response.json({ok:true,message:"Clan join request submitted for review."});
}
