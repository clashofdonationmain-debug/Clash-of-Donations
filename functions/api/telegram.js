// COD Telegram admin webhook. All approval actions require the configured admin account.
// Deployment refresh: ensure the latest Cloudflare Pages production environment variables are loaded.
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
  if(!adminId||(String(callback.from?.id)!==adminId&&String(callback.message?.chat?.id)!==adminId)){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Admin access denied",show_alert:true});return Response.json({ok:true})}
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Database is not configured",show_alert:true});return Response.json({ok:true})}
  const m=/^(clan|clanrem):(approve|reject):(\d+)(?::(ac|fair|private))?$/.exec(String(callback.data||""));
  if(!m){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Unknown action"});return Response.json({ok:true})}
  const [,kind,decision,id,category="ac"]=m,removal=kind==="clanrem",table="clan_requests";
  try{await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Processing approval…"});}catch{}
  if(removal){
   const reviewed=await fetch(api(env,"/rpc/cod_review_clan_removal"),{method:"POST",headers:dbHeaders(env),body:JSON.stringify({p_request_id:Number(id),p_decision:decision,p_admin_id:adminId})});
   if(!reviewed.ok){const detail=await reviewed.text();await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — removal review failed. Please retry after admin checks the database."});return Response.json({ok:true,error:detail});}
   const result=await reviewed.json();
   
   const note=decision==="approve"?"REMOVAL APPROVED: "+result.tag+"\nClan is now hidden from the approved COD leaderboard. Existing snapshots are preserved.":"REMOVAL REJECTED: "+result.tag;
   await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:note});
   return Response.json({ok:true});
  }
  let rowsRes;try{rowsRes=await fetch(api(env,"/clan_requests?id=eq."+id+"&status=eq.pending&select=id,tag,leader_player_tag"),{headers:dbHeaders(env)});}catch(error){await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — database connection error. No changes were made."});return Response.json({ok:true});}
  if(!rowsRes.ok){await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — database error. Request was not changed."});return Response.json({ok:true})}
  const rows=await rowsRes.json();if(!rows.length){await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"This request was already reviewed or no longer exists."});return Response.json({ok:true})}
  const req=rows[0];
  if(decision==="reject"){
   const patch=await fetch(api(env,"/clan_requests?id=eq."+id+"&status=eq.pending"),{method:"PATCH",headers:{...dbHeaders(env),Prefer:"return=minimal"},body:JSON.stringify({status:"rejected",reviewed_at:new Date().toISOString(),reviewed_by:adminId})});
   if(!patch.ok){await tg(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"Could not reject request",show_alert:true});return Response.json({ok:true})}
   
   await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"JOIN REJECTED: "+req.tag});
   return Response.json({ok:true});
  }
  if(!env.COC_API_TOKEN){await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — official Clash of Clans API is not configured."});return Response.json({ok:true})}
  let gameClan;
  try{
   const gameRes=await fetch("https://cocproxy.royaleapi.dev/v1/clans/"+encodeURIComponent(req.tag),{headers:{Authorization:"Bearer "+env.COC_API_TOKEN,Accept:"application/json"}});
   if(!gameRes.ok)throw new Error("Official clan lookup failed");
   gameClan=await gameRes.json();
   const currentLeader=String(gameClan?.memberList?.find(member=>member.role==="leader")?.tag||"").toUpperCase();
   if(currentLeader!==String(req.leader_player_tag||"").toUpperCase())throw new Error("The verified requester is no longer the current clan leader");
  }catch(error){
   await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — "+(error.message||"Could not verify clan with Supercell")});
   return Response.json({ok:true});
  }
  const leaderName=String(gameClan?.memberList?.find(member=>member.role==="leader")?.name||"");
  let approved;try{approved=await fetch(api(env,"/rpc/cod_approve_clan_request"),{method:"POST",headers:dbHeaders(env),body:JSON.stringify({p_request_id:Number(id),p_admin_id:adminId,p_clan_name:String(gameClan.name||req.tag),p_leader_name:leaderName,p_description:String(gameClan.description||""),p_category:category})});}catch(error){await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — database connection error. No clan was uploaded; please retry."});return Response.json({ok:true});}
  if(!approved.ok){const detail=await approved.text();await tg(env,"editMessageText",{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:"APPROVAL FAILED — database rejected the request. No clan was added. Admin must inspect the RPC error."});return Response.json({ok:true,error:detail})}
  const result=await approved.json();
  
  const categoryLabel={ac:"AC Clans",fair:"Fair Clans",private:"Private Clans"}[result.category||category]||"AC Clans";
  const note="CLAN APPROVED & UPLOADED ✓\n"+String(result.name||gameClan.name||req.tag)+" ("+req.tag+")\nLeader: "+(leaderName||req.leader_player_tag)+"\nCategory: "+categoryLabel+"\nAdded to All Clans and "+categoryLabel+".\nTracking starts now; no earlier history is imported.";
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
     for(const row of rows)await tg(env,"sendMessage",{chat_id:chatId,text:"Request #"+row.id+"\\nClan tag: "+row.tag+"\\nVerified leader: "+row.leader_player_tag,reply_markup:{inline_keyboard:removal?[[{text:"Approve removal",callback_data:"clanrem:approve:"+row.id},{text:"Reject",callback_data:"clanrem:reject:"+row.id}]]:[[{text:"Approve → AC",callback_data:"clan:approve:"+row.id+":ac"},{text:"Approve → Fair",callback_data:"clan:approve:"+row.id+":fair"}],[{text:"Approve → Private",callback_data:"clan:approve:"+row.id+":private"},{text:"Reject",callback_data:"clan:reject:"+row.id}]]}});
     return Response.json({ok:true});
    }
   }
  }
 }else if(command==="/move"){
  if(!isAdmin)reply="Access denied.";
  else{
   const parts=String(msg.text||"").trim().split(/\\s+/),tag=String(parts[1]||"").toUpperCase(),category=String(parts[2]||"").toLowerCase();
   if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)||!["ac","fair","private"].includes(category))reply="Usage: /move #CLANTAG ac|fair|private";
   else{
    const moved=await fetch(api(env,"/clans?tag=eq."+encodeURIComponent(tag)+"&approved=eq.true"),{method:"PATCH",headers:{...dbHeaders(env),Prefer:"return=representation"},body:JSON.stringify({category})});
    if(!moved.ok)reply="Could not move clan. Check database response.";
    else{const rows=await moved.json();reply=rows.length?"CLAN CATEGORY UPDATED ✓\\n"+tag+" moved to "+({ac:"AC Clans",fair:"Fair Clans",private:"Private Clans"}[category])+".\\nIt remains in All Clans.":"Approved clan not found.";}
   }
  }
 }else reply=isAdmin?"Admin verified. Use /admin, /pending, /removals or /move.":"I received your message. Use /help.";
 await tg(env,"sendMessage",{chat_id:chatId,text:reply});return Response.json({ok:true});
}