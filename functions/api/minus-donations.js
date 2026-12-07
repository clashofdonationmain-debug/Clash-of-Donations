// Public audit view for COD's automatic minus-donation ledger.
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"application/json"}});
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({ok:false,error:"Database is not configured"},503);
 const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1",key=env.SUPABASE_SERVICE_ROLE_KEY;
 const headers={apikey:key,Authorization:"Bearer "+key,Accept:"application/json"};
 try{
  const [eventsRes,clansRes]=await Promise.all([
   fetch(base+"/cod_departed_members?select=clan_tag,player_tag,player_name,exp_level,donations_at_leave,received_at_leave,left_at&order=left_at.desc&limit=1000",{headers}),
   fetch(base+"/clans?select=tag,name,leader_name,approved,removed_at",{headers})
  ]);
  if(!eventsRes.ok||!clansRes.ok)return json({ok:false,error:"Could not load minus-donation audit data"},502);
  const [events,clans]=await Promise.all([eventsRes.json(),clansRes.json()]);
  const names=new Map(clans.map(c=>[String(c.tag).toUpperCase(),c]));
  const rows=events.map(e=>{const c=names.get(String(e.clan_tag).toUpperCase())||{};return {...e,clan_name:c.name||e.clan_tag,clan_approved:c.approved===true&&!c.removed_at};});
  const verified=rows.filter(r=>r.clan_approved);
  return json({ok:true,event_count:verified.length,donated_removed:verified.reduce((n,r)=>n+(Number(r.donations_at_leave)||0),0),received_removed:verified.reduce((n,r)=>n+(Number(r.received_at_leave)||0),0),events:verified});
 }catch{return json({ok:false,error:"Minus-donation service could not reach Supabase"},502);}
}