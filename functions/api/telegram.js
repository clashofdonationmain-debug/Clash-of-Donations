// COD Telegram admin bot webhook. Requires Pages secrets:
// TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, COD_ADMIN_CHAT_ID,
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
const api = (env, path) => env.SUPABASE_URL.replace(/\/$/,"") + "/rest/v1" + path;
const dbHeaders = (env) => ({
  "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
  "Authorization": "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
  "Content-Type": "application/json",
  "Prefer": "return=representation"
});
async function tg(env, method, payload) {
  return fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/" + method, {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)
  });
}
export async function onRequest({request,env}) {
  if(request.method!=="POST") return Response.json({ok:false,error:"Method not allowed"},{status:405});
  if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET) return Response.json({ok:false,error:"Bot not configured"},{status:503});
  if(request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET) return Response.json({ok:false,error:"Unauthorized"},{status:401});
  let update;
  try{update=await request.json()}catch{return Response.json({ok:false,error:"Invalid JSON"},{status:400})}

  const callback=update.callback_query;
  if(callback){
    const adminId=String(env.COD_ADMIN_CHAT_ID||"");
    if(!adminId || String(callback.from?.id)!==adminId){
      await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Admin access denied",show_alert:true});
      return Response.json({ok:true});
    }
    if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY){
      await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Database is not configured",show_alert:true});
      return Response.json({ok:true});
    }
    const match=/^clan:(approve|reject):(\d+)$/.exec(String(callback.data||""));
    if(!match){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Unknown action"});return Response.json({ok:true})}
    const [,decision,id]=match;
    const rowsRes=await fetch(api(env,"/clan_requests?id=eq."+id+"&status=eq.pending&select=id,tag,leader_player_tag"),{headers:dbHeaders(env)});
    if(!rowsRes.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Database error",show_alert:true});return Response.json({ok:true})}
    const rows=await rowsRes.json();
    if(!rows.length){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Request already reviewed or not found",show_alert:true});return Response.json({ok:true})}
    const req=rows[0];
    const patch=await fetch(api(env,"/clan_requests?id=eq."+id+"&status=eq.pending"),{
      method:"PATCH",headers:{...dbHeaders(env),"Prefer":"return=minimal"},
      body:JSON.stringify({status:decision==="approve"?"approved":"rejected",reviewed_at:new Date().toISOString(),reviewed_by:adminId})
    });
    if(!patch.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Could not update request",show_alert:true});return Response.json({ok:true})}
    await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Request "+decision+"d"});
    const note=decision==="approve"
      ? "APPROVED: "+req.tag+"\nLeader player tag: "+req.leader_player_tag+"\nRequest status saved. Live clan data tracking still needs official API integration."
      : "REJECTED: "+req.tag+"\nLeader player tag: "+req.leader_player_tag;
    await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:note});
    return Response.json({ok:true});
  }

  const msg=update.message;
  const chatId=msg?.chat?.id;
  const command=String(msg?.text||"").trim().split(/\s+/)[0].toLowerCase();
  if(!chatId||!command) return Response.json({ok:true});
  const isAdmin=Boolean(env.COD_ADMIN_CHAT_ID)&&String(chatId)===String(env.COD_ADMIN_CHAT_ID);
  let reply;
  if(command==="/start"){
    reply="Welcome to Clash of Donations Admin Bot.\n\nWebhook connected. Use /help for commands.";
  }else if(command==="/id"){
    reply="Your chat ID: "+chatId+"\nKeep it private. Add it to Cloudflare as COD_ADMIN_CHAT_ID.";
  }else if(command==="/help"){
    reply="COD Admin Bot commands:\n/start - Start bot\n/id - Show your chat ID\n/help - Help\n/admin - Admin status\n/pending - List pending clan requests (admin only)";
  }else if(command==="/admin"){
    reply=isAdmin
      ?"COD ADMIN VERIFIED\nBot webhook: connected\nDatabase: "+(env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY?"configured":"not configured")+"\nUse /pending to review clan requests."
      :"Access denied. This Telegram account is not registered as COD admin.";
  }else if(command==="/pending"){
    if(!isAdmin) reply="Access denied.";
    else if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY) reply="Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as Cloudflare Pages secrets.";
    else{
      const res=await fetch(api(env,"/clan_requests?status=eq.pending&select=id,tag,leader_player_tag,requested_at&order=requested_at.asc&limit=10"),{headers:dbHeaders(env)});
      if(!res.ok) reply="Could not read clan requests from database.";
      else{
        const rows=await res.json();
        if(!rows.length) reply="No pending clan join requests.";
        else{
          reply="Pending clan requests: "+rows.length+"\nApprove or reject each request using its buttons below.";
          await tg(env,"sendMessage",{chat_id:chatId,text:reply});
          for(const row of rows){
            await tg(env,"sendMessage",{chat_id:chatId,text:"Request #"+row.id+"\nClan tag: "+row.tag+"\nLeader player tag: "+row.leader_player_tag,reply_markup:{inline_keyboard:[[{text:"Approve",callback_data:"clan:approve:"+row.id},{text:"Reject",callback_data:"clan:reject:"+row.id}]]}});
          }
          return Response.json({ok:true});
        }
      }
    }
  }else{
    reply=isAdmin?"Admin verified. Use /admin or /pending.":"I received your message. Use /help.";
  }
  await tg(env,"sendMessage",{chat_id:chatId,text:reply});
  return Response.json({ok:true});
}
