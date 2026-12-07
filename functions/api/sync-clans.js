// Scheduled COD live-data collector. Invoke only from the trusted scheduler.
const API_BASE = "https://cocproxy.royaleapi.dev/v1";
const json = (body, status=200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const cleanTag = value => String(value || "").trim().toUpperCase();
const seasonKey = () => {
  const d = new Date();
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth()+1).padStart(2,"0");
};
export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ ok:false, error:"Method not allowed" },405);
  if (!env.COD_SYNC_SECRET || !env.COC_API_TOKEN || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ ok:false, error:"Live sync service is missing one or more required server secrets." },503);
  }
  const supplied = request.headers.get("Authorization") || "";
  if (supplied !== "Bearer " + env.COD_SYNC_SECRET) return json({ ok:false, error:"Unauthorized" },401);
  const base = env.SUPABASE_URL.replace(/\/$/,"") + "/rest/v1";
  const dbKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const dbHeaders = { apikey:dbKey, Authorization:"Bearer "+dbKey, Accept:"application/json", "Content-Type":"application/json" };
  try {
    const listRes = await fetch(base + "/clans?select=tag,tracking_started_at&approved=eq.true&removed_at=is.null&tracking_started_at=not.is.null&order=tag.asc", { headers:dbHeaders });
    if (!listRes.ok) return json({ok:false,error:"Could not load approved clans from Supabase."},502);
    const approved = await listRes.json();
    const results = [];
    const processClan = async (row) => {
      const tag = cleanTag(row.tag);
      if (!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)) { results.push({tag,ok:false,error:"Invalid clan tag"}); return; }
      try {
        const upstream = await fetch(API_BASE + "/clans/" + encodeURIComponent(tag), {
          headers: { Authorization:"Bearer "+env.COC_API_TOKEN, Accept:"application/json" }
        });
        if (!upstream.ok) {
          const detail = (await upstream.text()).slice(0,180);
          results.push({tag,ok:false,error:"Official API returned HTTP "+upstream.status,detail});
          return;
        }
        const clan = await upstream.json();
        const members = Array.isArray(clan.memberList) ? clan.memberList : [];
        const donated = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donations)||0),0);
        const received = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donationsReceived)||0),0);
        const leader = members.find(m=>m.role==="leader");
        const update = {
          name: String(clan.name || ""),
          leader_name: String(leader?.name || ""),
          leader_player_tag: cleanTag(leader?.tag || "") || null,
          description: String(clan.description || ""),
          badge_url: clan.badgeUrls?.medium || clan.badgeUrls?.small || null,
          approved: true
        };
        const patch = await fetch(base+"/clans?tag=eq."+encodeURIComponent(tag), {
          method:"PATCH", headers:{...dbHeaders,Prefer:"return=minimal"}, body:JSON.stringify(update)
        });
        if (!patch.ok) {
          results.push({tag,ok:false,error:"Could not update clan profile in Supabase."});
          return;
        }
        const snapshot = await fetch(base+"/clan_snapshots", {
          method:"POST", headers:{...dbHeaders,Prefer:"return=minimal"},
          body:JSON.stringify({
            clan_tag:tag, season_key:seasonKey(), clan_rank:null,
            donated, received, member_count:Number(clan.members)||members.length
          })
        });
        if (!snapshot.ok) {
          results.push({tag,ok:false,error:"Clan profile refreshed, but snapshot could not be saved."});
          return;
        }
        const playerRows = members.filter(m => m.tag).map(m => ({
          clan_tag: tag,
          player_tag: cleanTag(m.tag),
          player_name: String(m.name || ""),
          exp_level: Math.max(0, Number(m.expLevel) || 0),
          town_hall_level: m.townHallLevel===null || m.townHallLevel===undefined || !Number.isInteger(Number(m.townHallLevel)) || Number(m.townHallLevel)<1 || Number(m.townHallLevel)>19 ? null : Number(m.townHallLevel),
          donations: Math.max(0, Number(m.donations) || 0),
          donations_received: Math.max(0, Number(m.donationsReceived) || 0)
        }));
        let playerSnapshotSaved = true;
        if (playerRows.length) {
          const playerSave = await fetch(base+"/player_snapshots", {
            method:"POST", headers:{...dbHeaders,Prefer:"return=minimal"},
            body:JSON.stringify(playerRows)
          });
          playerSnapshotSaved = playerSave.ok;
        }

        // Maintain an authoritative current-roster table. A player missing from
        // the latest official roster is recorded once in the departure ledger,
        // then removed from current membership so rankings exclude them.
        let rosterSynced = false;
        if (playerSnapshotSaved) {
          const currentRes = await fetch(base+"/cod_current_members?select=clan_tag,player_tag,player_name,exp_level,town_hall_level,donations,donations_received,last_seen_at&clan_tag=eq."+encodeURIComponent(tag), {headers:dbHeaders});
          if (currentRes.ok) {
            const previous = await currentRes.json();
            const present = new Set(playerRows.map(p=>cleanTag(p.player_tag)));
            const departed = previous.filter(p=>!present.has(cleanTag(p.player_tag)));
            let departureSave = true;
            if (departed.length) {
              const events = departed.map(p=>({
                clan_tag:tag, player_tag:cleanTag(p.player_tag), player_name:String(p.player_name||""),
                exp_level:Number(p.exp_level)||0, town_hall_level:p.town_hall_level??null,
                donations_at_leave:Math.max(0,Number(p.donations)||0),
                received_at_leave:Math.max(0,Number(p.donations_received)||0),
                left_at:p.last_seen_at
              }));
              const eventRes = await fetch(base+"/cod_departed_members?on_conflict=clan_tag,player_tag,left_at", {
                method:"POST", headers:{...dbHeaders,Prefer:"resolution=ignore-duplicates,return=minimal"},
                body:JSON.stringify(events)
              });
              departureSave = eventRes.ok;
            }
            let currentSave = true;
            if (playerRows.length) {
              const rosterRows = playerRows.map(p=>({...p,last_seen_at:new Date().toISOString()}));
              const rosterRes = await fetch(base+"/cod_current_members?on_conflict=clan_tag,player_tag", {
                method:"POST", headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},
                body:JSON.stringify(rosterRows)
              });
              currentSave = rosterRes.ok;
            }
            let removalSave = true;
            if (departureSave && currentSave) {
              for (const p of departed) {
                const del = await fetch(base+"/cod_current_members?clan_tag=eq."+encodeURIComponent(tag)+"&player_tag=eq."+encodeURIComponent(cleanTag(p.player_tag)), {
                  method:"DELETE", headers:{...dbHeaders,Prefer:"return=minimal"}
                });
                if (!del.ok) removalSave = false;
              }
            } else removalSave = false;
            rosterSynced = departureSave && currentSave && removalSave;
          }
        }
        results.push({tag,ok:playerSnapshotSaved&&rosterSynced,donated,received,member_count:members.length,player_snapshots_saved:playerSnapshotSaved?playerRows.length:0,roster_synced:rosterSynced,player_snapshot_error:playerSnapshotSaved?undefined:"Player snapshots could not be saved"});
      } catch (error) {
        results.push({tag,ok:false,error:String(error?.message||"Fetch failed").slice(0,180)});
      }
    };
    // Process in small parallel batches so the last clans are not skipped
    // when a sequential run approaches the Pages Function execution limit.
    for (let i=0;i<approved.length;i+=2) {
      await Promise.all(approved.slice(i,i+2).map(processClan));
    }
    return json({ok:results.every(r=>r.ok),checked:approved.length,saved:results.filter(r=>r.ok).length,results,completed_at:new Date().toISOString()});
  } catch {
    return json({ok:false,error:"Live sync could not reach Supabase."},502);
  }
}
