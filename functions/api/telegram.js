// COD Telegram admin webhook. All approval actions require the configured admin account.
const api=(env,path)=>env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1"+path;
const dbHeaders=env=>({apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"});
async function tg(env,method,payload){return fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})}
export async function onRequest({request,env}){
 if(request.method!=="POST")return Response.json({ok:false,error:"Method not allowed"},{status:405});
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return Response.json({ok:false,error:"Bot not configured"},{status:503});
 if(request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET)return Response.json({ok:false,error:"Unauthorized"},{status:401});
 let update;try{update=await request.json()}catch{return Response.json({ok:false,error:"Invalid JSON"},{status:400})}
 const callback=update.callback_query;
 if(callback){
  const adminId=String(env.COD_ADMIN_CHAT_ID||"");
  if(!adminId||String(callback.from?.id)!==adminId){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Admin access denied",show_alert:true});return Response.json({ok:true})}
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Database is not configured",show_alert:true});return Response.json({ok:true})}
  const m=/^(clan|clanrem):(approve|reject):(\d+)$/.exec(String(callback.data||""));
  if(!m){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Unknown action"});return Response.json({ok:true})}
  const [,kind,decision,id]=m,removal=kind==="clanrem",table=removal?"clan_removal_requests":"clan_requests";
  if(removal){
   const reviewed=await fetch(api(env,"/rpc/cod_review_clan_removal"),{method:"POST",headers:dbHeaders(env),body:JSON.stringify({p_request_id:Number(id),p_decision:decision,p_admin_id:adminId})});
   if(!reviewed.ok){const detail=await reviewed.text();await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Removal review failed. Check database migration.",show_alert:true});return Response.json({ok:true,error:detail});}
   const result=await reviewed.json();
   await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Removal "+decision+"d"});
   const note=decision==="approve"?"REMOVAL APPROVED: "+result.tag+"\\nClan is now hidden from the approved COD leaderboard. Existing snapshots are preserved.":"REMOVAL REJECTED: "+result.tag;
   await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:note});
   return Response.json({ok:true});
  }
  const rowsRes=await fetch(api(env,"/"+table+"?id=eq."+id+"&status=eq.pending&select=id,tag,leader_player_tag"),{headers:dbHeaders(env)});
  if(!rowsRes.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Database error",show_alert:true});return Response.json({ok:true})}
  const rows=await rowsRes.json();if(!rows.length){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Request already reviewed or not found",show_alert:true});return Response.json({ok:true})}
  const req=rows[0],status=decision==="approve"?"approved":"rejected";
  const patch=await fetch(api(env,"/"+table+"?id=eq."+id+"&status=eq.pending"),{method:"PATCH",headers:{...dbHeaders(env),Prefer:"return=minimal"},body:JSON.stringify({status,reviewed_at:new Date().toISOString(),reviewed_by:adminId})});
  if(!patch.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Could not update request",show_alert:true});return Response.json({ok:true})}
  if(removal&&decision==="approve"){
   const removed=await fetch(api(env,"/clans?tag=eq."+encodeURIComponent(req.tag)+"&approved=eq.true"),{method:"PATCH",headers:{...dbHeaders(env),Prefer:"return=minimal"},body:JSON.stringify({approved:false,tracking_started_at:null})});
   if(!removed.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Request approved, but clan status update failed. Check database.",show_alert:true});return Response.json({ok:true})}
  }
  await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:removal?"Removal "+decision+"d":"Join request "+decision+"d"});
  const note=removal?(decision==="approve"?"REMOVAL APPROVED: "+req.tag+"\nClan is now hidden from the approved COD leaderboard. Existing snapshots are preserved.":"REMOVAL REJECTED: "+req.tag):(decision==="approve"?"JOIN APPROVED: "+req.tag+"\nLeader player tag: "+req.leader_player_tag+"\nLive tracking still requires the approved-clan data collector.":"JOIN REJECTED: "+req.tag);
  await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:note});
  return Response.json({ok:true});
 }
 const msg=update.message,chatId=msg?.chat?.id,command=String(msg?.text||"").trim().split(/\s+/)[0].toLowerCase();
 if(!chatId||!command)return Response.json({ok:true});
 const isAdmin=Boolean(env.COD_ADMIN_CHAT_ID)&&String(chatId)===String(env.COD_ADMIN_CHAT_ID);let reply;
 if(command==="/start")reply="Welcome to Clash of Donations Admin Bot.\n\nWebhook connected. Use /help for commands.";
 else if(command==="/id")reply="Your chat ID: "+chatId+"\nKeep it private. Use it only for COD admin setup.";
 else if(command==="/help")reply="COD Admin Bot commands:\n/start - Start bot\n/id - Show your chat ID\n/help - Help\n/admin - Admin status\n/pending - Pending join requests\n/removals - Pending clan removal requests";
 else if(command==="/admin")reply=isAdmin?"COD ADMIN VERIFIED\nBot webhook: connected\nDatabase: "+(env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY?"configured":"not configured"):"Access denied.";
 else if(command==="/pending"||command==="/removals"){
  if(!isAdmin)reply="Access denied.";
  else if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)reply="Supabase is not configured.";
  else{
   const removal=command==="/removals",table=removal?"clan_removal_requests":"clan_requests";
   const res=await fetch(api(env,"/"+table+"?status=eq.pending&select=id,tag,leader_player_tag,requested_at&order=requested_at.asc&limit=10"),{headers:dbHeaders(env)});
   if(!res.ok)reply="Could not read requests from database.";
   else{const rows=await res.json();if(!rows.length)reply=removal?"No pending clan removal requests.":"No pending clan join requests.";
    else{await tg(env,"sendMessage",{chat_id:chatId,text:"Pending "+(removal?"clan removal":"clan join")+" requests: "+rows.length});
     for(const row of rows)await tg(env,"sendMessage",{chat_id:chatId,text:"Request #"+row.id+"\nClan tag: "+row.tag+"\nVerified leader: "+row.leader_player_tag,reply_markup:{inline_keyboard:[[{text:removal?"Approve removal":"Approve",callback_data:(removal?"clanrem":"clan")+":approve:"+row.id},{text:"Reject",callback_data:(removal?"clanrem":"clan")+":reject:"+row.id}]]}});
     return Response.json({ok:true});
    }
   }
  }
 }else reply=isAdmin?"Admin verified. Use /admin, /pending or /removals.":"I received your message. Use /help.";
 await tg(env,"sendMessage",{chat_id:chatId,text:reply});return Response.json({ok:true});
}