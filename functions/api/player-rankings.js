// Real player rankings from the latest approved-clan player snapshots.
export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store" };
  if (request.method !== "GET") return Response.json({ok:false,error:"Method not allowed"},{status:405,headers});
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ok:false,error:"Player service is not configured"},{status:503,headers});
  const base=env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
  const h={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"};
  try {
    const clansRes=await fetch(base+"/clans?select=tag,name,badge_url,approved,tracking_started_at,removed_at",{headers:h});
    if(!clansRes.ok)return Response.json({ok:false,error:"Could not load clan records."},{status:502,headers});
    const clans=await clansRes.json();
    // Rankings are based on the latest verified current-roster table.
    // Departed players remain in the audit ledger but are excluded immediately
    // from COD's active donation and level rankings.
    const rosterRes=await fetch(base+"/cod_current_members?select=clan_tag,player_tag,player_name,exp_level,town_hall_level,donations,donations_received,last_seen_at&order=donations.desc&limit=50000",{headers:h});
    if(!rosterRes.ok)return Response.json({ok:false,error:"Could not load current clan members."},{status:502,headers});
    const roster=await rosterRes.json();
    const byTag=new Map(clans.map(c=>[String(c.tag).toUpperCase(),c]));
    const latest=new Map();
    for(const p of roster){
      const clan=byTag.get(String(p.clan_tag).toUpperCase());
      if(!clan||!clan.approved||clan.removed_at||!clan.tracking_started_at||new Date(p.last_seen_at)<new Date(clan.tracking_started_at))continue;
      const tag=String(p.player_tag||"").toUpperCase();
      if(!tag)continue;
      latest.set(tag,{player_tag:tag,player_name:p.player_name,exp_level:Number(p.exp_level)||0,town_hall_level:p.town_hall_level===null||p.town_hall_level===undefined||!Number.isInteger(Number(p.town_hall_level))||Number(p.town_hall_level)<1||Number(p.town_hall_level)>19?null:Number(p.town_hall_level),donations:Number(p.donations)||0,donations_received:Number(p.donations_received)||0,clan_tag:p.clan_tag,clan_name:clan.name,clan_badge_url:clan.badge_url||null,captured_at:p.last_seen_at});
    }
    const rows=[...latest.values()];
    const updatedAt=rows.reduce((latestTime,row)=>!latestTime||new Date(row.captured_at)>new Date(latestTime)?row.captured_at:latestTime,null);
    const topDonation=[...rows].sort((a,b)=>b.donations-a.donations).slice(0,200);
    const highestLevel=[...rows].sort((a,b)=>b.exp_level-a.exp_level||b.donations-a.donations).slice(0,200);
    return Response.json({ok:true,player_count:rows.length,top_donations:topDonation,highest_levels:highestLevel,updated_at:updatedAt},{headers});
  } catch {
    return Response.json({ok:false,error:"Player service could not reach Supabase."},{status:502,headers});
  }
}