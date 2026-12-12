// Scheduled COD live-data collector. Invoke only from the trusted scheduler.
const API_BASE = "https://cocproxy.royaleapi.dev/v1";
const json = (body, status=200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const cleanTag = value => String(value || "").trim().toUpperCase();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let nextApiSlot = 0;
let blockedUntil = 0;
const apiRequest = async (url, token) => {
  for (let attempt=0; attempt<3; attempt++) {
    const now = Date.now();
    const slot = Math.max(now, nextApiSlot, blockedUntil);
    nextApiSlot = slot + 1200;
    if (slot > now) await wait(slot-now);
    const response = await fetch(url, {
      headers: { Authorization:"Bearer "+token, Accept:"application/json" }
    });
    // A 503 maintenance response is not a token/rate-limit failure.
    // Do not sleep/retry here: return immediately so later clans are still checked.
    if (response.status === 503) return response;
    if (response.status !== 429 && response.status < 500) return response;
    if (attempt === 2) return response;
    const retryHeader = Number(response.headers.get("retry-after"));
    const proxyRetryUs = Number(response.headers.get("x-ratelimit-retry-after"));
    const delayMs = response.status === 429
      ? (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader*1000
        : Number.isFinite(proxyRetryUs) && proxyRetryUs > 0 ? Math.ceil(proxyRetryUs/1000) : 5000)
      : 1500 * (attempt+1);
    blockedUntil = Math.max(blockedUntil, Date.now()+Math.min(15000,delayMs));
    await wait(Math.min(15000,delayMs));
  }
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
    const requestUrl = new URL(request.url);
    let approved = [];
    let seasonSettings = {};
    const internalBatch = request.headers.get("X-COD-Internal-Batch") === "1" || requestUrl.searchParams.has("batch");
    if (internalBatch) {
      const context = await request.json();
      if (!Array.isArray(context.approved) || !context.seasonSettings || typeof context.seasonSettings !== "object") {
        return json({ok:false,error:"Invalid internal batch context."},400);
      }
      approved = context.approved;
      seasonSettings = context.seasonSettings;
    } else {
      const listRes = await fetch(base + "/clans?select=tag,tracking_started_at&approved=eq.true&removed_at=is.null&tracking_started_at=not.is.null&order=tag.asc", { headers:dbHeaders });
      if (!listRes.ok) return json({ok:false,error:"Could not load approved clans from Supabase."},502);
      approved = await listRes.json();
      // Clash of Clans Tournament reset: every month on the 28th at 10:30 Asia/Kolkata.
      // 10:30 IST is 05:00 UTC. Admin may still override the exact end timestamp.
      const nextTournamentReset=(afterMs)=>{
        const d=new Date(afterMs);
        let y=d.getUTCFullYear(),m=d.getUTCMonth();
        let candidate=Date.UTC(y,m,28,5,0,0);
        if(candidate<=afterMs)candidate=Date.UTC(y,m+1,28,5,0,0);
        return new Date(candidate).toISOString();
      };
      const seasonSettingsUrl=base+"/cod_site_settings?id=eq.1&select=season_start_at,season_end_at,season_key";
      const seasonSettingsRes=await fetch(seasonSettingsUrl,{headers:dbHeaders});
      if(!seasonSettingsRes.ok)return json({ok:false,error:"Could not load COD season settings."},502);
      const seasonSettingsRows=await seasonSettingsRes.json();
      seasonSettings=seasonSettingsRows[0]||{};
      if(!seasonSettings.season_end_at){
        const automaticEnd=nextTournamentReset(Date.now());
        const init=await fetch(base+"/cod_site_settings?id=eq.1&season_end_at=is.null",{method:"PATCH",headers:{...dbHeaders,Prefer:"return=minimal"},body:JSON.stringify({season_end_at:automaticEnd,updated_at:new Date().toISOString()})});
        if(!init.ok)return json({ok:false,error:"Could not initialize automatic monthly tournament reset."},502);
        seasonSettings={...seasonSettings,season_end_at:automaticEnd};
      }
    }
    const now=Date.now();
    const configuredSeasonEndMs=new Date(seasonSettings.season_end_at||"").getTime();
    const seasonEnded=Number.isFinite(configuredSeasonEndMs)&&configuredSeasonEndMs<=now;
    const currentSeasonKey=seasonSettings.season_key||"COD";
    // Backward-compatible orchestrator: the already-deployed Cron Worker calls
    // this endpoint without a batch parameter. Fan out into small independent
    // Pages Function invocations so each stays below the Free subrequest cap.
    const batchSize = 2;
    const batchParam = requestUrl.searchParams.get("batch");
    if (batchParam === null) {
      const batchCount = Math.ceil(approved.length / batchSize);
      const combined = { checked:0, saved:0, results:[] };
      for (let batch=0; batch<batchCount; batch++) {
        const childUrl = new URL(request.url);
        childUrl.searchParams.set("batch", String(batch));
        const child = await fetch(childUrl.toString(), {
          method:"POST",
          headers:{
            Authorization:supplied,
            "X-COD-Internal-Batch":"1",
            "Content-Type":"application/json",
            Accept:"application/json"
          },
          body:JSON.stringify({approved,seasonSettings})
        });
        const body = await child.text();
        let payload = null;
        try { payload = JSON.parse(body); } catch {}
        if (!child.ok || !payload || !Array.isArray(payload.results)) {
          return json({
            ok:false,
            error:"A COD sync batch invocation failed.",
            batch,
            http_status:child.status,
            detail:body.slice(0,500),
            checked:combined.checked,
            saved:combined.saved,
            results:combined.results
          },502);
        }
        combined.checked += Number(payload.checked)||0;
        combined.saved += Number(payload.saved)||0;
        combined.results.push(...payload.results);
      }
      return json({
        ok:combined.results.every(item=>item.ok===true),
        checked:combined.checked,
        total:approved.length,
        saved:combined.saved,
        batches:batchCount,
        results:combined.results,
        completed_at:new Date().toISOString()
      });
    }
    const requestedBatch = Number(batchParam);
    const batchIndex = Number.isInteger(requestedBatch) && requestedBatch >= 0 ? requestedBatch : 0;
    const selected = approved.slice(batchIndex * batchSize, (batchIndex + 1) * batchSize);
    const results = [];
  const recordResult = async (result) => {
    results.push(result);
    try {
      const shouldPersist=result.ok!==true||!result.previous_checked_at||Date.now()-new Date(result.previous_checked_at).getTime()>=5*60*1000;
      if(shouldPersist) await fetch(base + "/cod_sync_status?on_conflict=clan_tag", {
        method: "POST",
        headers: { ...dbHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          clan_tag: result.tag,
          ok: result.ok === true,
          error_code: result.http_status || null,
          error_message: result.ok === true ? null : String(result.error || "Unknown sync error").slice(0,500),
          error_detail: result.ok === true ? null : String(result.detail || "").slice(0,1500) || null,
          rate_limit_limit: result.rate_limit_limit == null ? null : String(result.rate_limit_limit),
          rate_limit_remaining: result.rate_limit_remaining == null ? null : String(result.rate_limit_remaining),
          checked_at: new Date().toISOString(),
          member_count: result.member_count || 0,
          player_snapshots_saved: result.player_snapshots_saved || 0
        })
      });
    } catch (error) {
      console.error("Could not persist COD sync status:", result.tag, String(error?.message || error));
    }
  };
    const processClan = async (row) => {
      const tag = cleanTag(row.tag);
      if (!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)) { await recordResult({tag,ok:false,error:"Invalid clan tag"}); return; }
      try {
        const upstream = await apiRequest(API_BASE + "/clans/" + encodeURIComponent(tag), env.COC_API_TOKEN);
        if (!upstream.ok) {
          const detail = (await upstream.text()).slice(0,180);
          await recordResult({tag,ok:false,error:"Official API returned HTTP "+upstream.status,http_status:upstream.status,detail,rate_limit_limit:upstream.headers.get("x-ratelimit-limit"),rate_limit_remaining:upstream.headers.get("x-ratelimit-remaining")});
          return;
        }
        const clan = await upstream.json();
        const members = Array.isArray(clan.memberList) ? clan.memberList : [];
        // Do not replace the roster with an incomplete upstream response.
        const reportedMembers = Number(clan.members);
        if (!members.length || (Number.isFinite(reportedMembers) && reportedMembers > 0 && members.length !== reportedMembers)) {
          await recordResult({tag,ok:false,error:"Upstream roster was empty or incomplete; previous member records were preserved."});
          return;
        }
        const donated = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donations)||0),0);
        const received = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donationsReceived)||0),0);
        const leader = members.find(m=>m.role==="leader");
        const update = {
          name: String(clan.name || ""),
          leader_name: String(leader?.name || ""),
          leader_player_tag: cleanTag(leader?.tag || "") || null,
          description: String(clan.description || ""),
          badge_url: clan.badgeUrls?.medium || clan.badgeUrls?.small || null,
        };
        const memberCount=Number(clan.members)||members.length;
        const snapshotLookback = new Date(Date.now() - 12 * 60 * 1000).toISOString();
        const baselineRes=await fetch(base+"/rpc/cod_sync_baseline",{
          method:"POST",headers:{...dbHeaders,Prefer:"return=representation"},
          body:JSON.stringify({p_clan_tag:tag,p_season_key:currentSeasonKey,p_snapshot_since:snapshotLookback})
        });
        if(!baselineRes.ok){await recordResult({tag,ok:false,error:"Could not load compact sync baseline.",http_status:baselineRes.status,detail:(await baselineRes.text()).slice(0,500)});return;}
        const baseline=await baselineRes.json();
        const latestClan=baseline?.clan_snapshot||null;
        const existingProfile=baseline?.clan_profile||{};
        const profileChanged=Object.keys(update).some(key=>(existingProfile[key]??null)!==(update[key]??null));
        if(profileChanged){
          const patch=await fetch(base+"/clans?tag=eq."+encodeURIComponent(tag),{method:"PATCH",headers:{...dbHeaders,Prefer:"return=minimal"},body:JSON.stringify(update)});
          if(!patch.ok){await recordResult({tag,ok:false,error:"Could not update clan profile in Supabase."});return;}
        }
        const clanSnapshotDue=!latestClan||Number(latestClan.donated)!==donated||Number(latestClan.received)!==received||Number(latestClan.member_count)!==memberCount||Date.now()-new Date(latestClan.captured_at).getTime()>=10*60*1000;
        if(clanSnapshotDue){
          const snapshot=await fetch(base+"/clan_snapshots",{
            method:"POST",headers:{...dbHeaders,Prefer:"return=minimal"},
            body:JSON.stringify({clan_tag:tag,season_key:currentSeasonKey,clan_rank:null,donated,received,member_count:memberCount})
          });
          if(!snapshot.ok){await recordResult({tag,ok:false,error:"Clan profile refreshed, but snapshot could not be saved."});return;}
        }
        const playerRows = members.filter(m => m.tag).map(m => ({
          clan_tag: tag,
          player_tag: cleanTag(m.tag),
          player_name: String(m.name || ""),
          exp_level: Math.max(0, Number(m.expLevel) || 0),
          town_hall_level: m.townHallLevel===null || m.townHallLevel===undefined || !Number.isInteger(Number(m.townHallLevel)) || Number(m.townHallLevel)<1 || Number(m.townHallLevel)>19 ? null : Number(m.townHallLevel),
          donations: Math.max(0, Number(m.donations) || 0),
          donations_received: Math.max(0, Number(m.donationsReceived) || 0),
          last_seen_at: new Date().toISOString()
        }));
        // Maintain a current roster and preserve the final counters of players who leave.
        const previousMembers = Array.isArray(baseline?.members) ? baseline.members : [];
        const previousByTag = new Map(previousMembers.map(m=>[cleanTag(m.player_tag),m]));
        // The compact baseline RPC returns only recent snapshots needed for the heartbeat.
        const latestSnapshotByTag=new Map();
        for(const snapshot of (Array.isArray(baseline?.snapshots) ? baseline.snapshots : [])){
          const playerTag=cleanTag(snapshot.player_tag);
          if(playerTag&&!latestSnapshotByTag.has(playerTag))latestSnapshotByTag.set(playerTag,snapshot);
        }
        const joinedAt = new Date().toISOString();
        for (const member of playerRows) member.joined_at = previousByTag.get(member.player_tag)?.joined_at || joinedAt;
        const presentTags = new Set(playerRows.map(m=>m.player_tag));
        const departed = previousMembers.filter(m=>!presentTags.has(cleanTag(m.player_tag))).map(m=>({
          clan_tag:tag, player_tag:cleanTag(m.player_tag), player_name:String(m.player_name||""),
          exp_level:Math.max(0,Number(m.exp_level)||0), town_hall_level:m.town_hall_level||null,
          donations_at_leave:Math.max(0,Number(m.donations)||0),
          received_at_leave:Math.max(0,Number(m.donations_received)||0),
          left_at:new Date().toISOString()
        })).filter(m=>m.donations_at_leave>0||m.received_at_leave>0);
        if (departed.length) {
          const departedSave = await fetch(base+"/cod_departed_members", {
            method:"POST", headers:{...dbHeaders,Prefer:"return=minimal"},
            body:JSON.stringify(departed)
          });
          if (!departedSave.ok) {
            await recordResult({tag,ok:false,error:"Could not preserve departed-player totals; current roster was not changed."});
            return;
          }
        }
        const departedTags = previousMembers.filter(m=>!presentTags.has(cleanTag(m.player_tag))).map(m=>cleanTag(m.player_tag));
        if (departedTags.length) {
          const inTags="("+departedTags.map(t=>'"'+t.replace(/"/g,"")+'"').join(",")+")";
          const removeRes=await fetch(base+"/cod_current_members?clan_tag=eq."+encodeURIComponent(tag)+"&player_tag=in."+encodeURIComponent(inTags),{
            method:"DELETE",headers:{...dbHeaders,Prefer:"return=minimal"}
          });
          if (!removeRes.ok) {
            await recordResult({tag,ok:false,error:"Departed players were preserved, but stale current-roster rows could not be removed."});
            return;
          }
        }
        const currentChanged=playerRows.some(member=>{
          const prev=previousByTag.get(member.player_tag);
          return !prev||Number(prev.exp_level)!==member.exp_level||Number(prev.town_hall_level||0)!==Number(member.town_hall_level||0)||Number(prev.donations)!==member.donations||Number(prev.donations_received)!==member.donations_received||String(prev.player_name||"")!==member.player_name||new Date(member.joined_at).getTime()!==new Date(prev.joined_at).getTime();
        });
        const heartbeatRosterDue=previousMembers.some(prev=>!prev.last_seen_at||Date.now()-new Date(prev.last_seen_at).getTime()>=10*60*1000);
        let currentSaved = true;
        if (playerRows.length&&(currentChanged||heartbeatRosterDue||departedTags.length)) {
          const currentSave=await fetch(base+"/cod_current_members?on_conflict=clan_tag,player_tag",{
            method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},
            body:JSON.stringify(playerRows)
          });
          currentSaved=currentSave.ok;
        }
        if (!currentSaved) {
          await recordResult({tag,ok:false,error:"Player snapshots saved, but current roster totals could not be refreshed."});
          return;
        }
        // Store player snapshots only when tracked values change, a player rejoins,
        // or a 10-minute heartbeat is due. This cuts duplicate rows without losing
        // the fresh boundary samples required by hourly and daily donation calculations.
        const snapshotRows=playerRows.filter(member=>{
          const previous=latestSnapshotByTag.get(member.player_tag);
          if(!previous)return true;
          if(new Date(member.joined_at)>new Date(previous.captured_at))return true;
          if(Number(previous.donations)!==Number(member.donations)||Number(previous.donations_received)!==Number(member.donations_received))return true;
          if(Number(previous.exp_level)!==Number(member.exp_level)||Number(previous.town_hall_level)!==Number(member.town_hall_level))return true;
          return Date.now()-new Date(previous.captured_at).getTime()>=10*60*1000;
        });
        let playerSnapshotSaved=true;
        if(snapshotRows.length){
          const playerSave=await fetch(base+"/player_snapshots?on_conflict=clan_tag,player_tag,snapshot_bucket",{
            method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},
            body:JSON.stringify(snapshotRows.map(({last_seen_at,joined_at,...row})=>row))
          });
          playerSnapshotSaved=playerSave.ok;
          if(!playerSnapshotSaved){
            const detail=(await playerSave.text()).slice(0,1200);
            await recordResult({tag,ok:false,error:"Current roster refreshed, but player snapshot insert failed.",http_status:playerSave.status,detail,member_count:members.length,current_members_saved:playerRows.length,player_snapshots_saved:0});
            return;
          }
        }
        // Capture Season History only once, five minutes before the configured
        // season boundary. The live roster/API sync above continues every minute.
        const seasonEndMs=new Date(seasonSettings.season_end_at).getTime();
        const freezeWindowOpen=Number.isFinite(seasonEndMs)&&Date.now()>=seasonEndMs-5*60*1000;
        if(freezeWindowOpen){
          const freezeCheck=await fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag&season_key=eq."+encodeURIComponent(currentSeasonKey)+"&clan_tag=eq."+encodeURIComponent(tag)+"&limit=1",{headers:dbHeaders});
          if(!freezeCheck.ok){
            await recordResult({tag,ok:false,error:"Could not check whether this clan's season snapshot is already frozen.",http_status:freezeCheck.status});
            return;
          }
          const alreadyFrozen=(await freezeCheck.json()).length>0;
          if(!alreadyFrozen){
            const frozenAt=new Date().toISOString();
            const summaryRows=playerRows.map(member=>({
              season_key:currentSeasonKey,clan_tag:tag,player_tag:member.player_tag,
              player_name:member.player_name,exp_level:member.exp_level,
              town_hall_level:member.town_hall_level,
              donations:member.donations,donations_received:member.donations_received,
              captured_at:frozenAt
            }));
            const summarySave=await fetch(base+"/cod_season_player_latest?on_conflict=season_key,clan_tag,player_tag",{
              method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},
              body:JSON.stringify(summaryRows)
            });
            if(!summarySave.ok){
              await recordResult({tag,ok:false,error:"Final season player snapshot could not be saved.",http_status:summarySave.status,detail:(await summarySave.text()).slice(0,800)});
              return;
            }
            const finalClanSave=await fetch(base+"/cod_season_clan_latest?on_conflict=season_key,clan_tag",{
              method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},
              body:JSON.stringify({clan_tag:tag,season_key:currentSeasonKey,clan_rank:null,donated,received,member_count:memberCount,captured_at:frozenAt})
            });
            if(!finalClanSave.ok){
              await recordResult({tag,ok:false,error:"Final season player data saved, but final clan snapshot failed.",http_status:finalClanSave.status,detail:(await finalClanSave.text()).slice(0,800)});
              return;
            }
            const freezeMark=await fetch(base+"/cod_season_freeze_status?on_conflict=season_key,clan_tag",{
              method:"POST",headers:{...dbHeaders,Prefer:"resolution=ignore-duplicates,return=minimal"},
              body:JSON.stringify({season_key:currentSeasonKey,clan_tag:tag,frozen_at:frozenAt,player_count:summaryRows.length,ok:true})
            });
            if(!freezeMark.ok){
              await recordResult({tag,ok:false,error:"Final season data saved, but freeze status could not be recorded.",http_status:freezeMark.status,detail:(await freezeMark.text()).slice(0,800)});
              return;
            }
          }
        }
        // Keep detailed player samples for 7 days (hourly/daily baselines).
        // Generic live clan snapshots are pruned after 90 days. Season archive
        // tables are managed atomically at rollover and retain exactly one
        // completed season; never prune a partially frozen current season here.
        let retentionCleanupOk=true;
        const cleanupTime=new Date();
        if(cleanupTime.getUTCHours()===3&&cleanupTime.getUTCMinutes()===0){
          const playerCutoff=new Date(Date.now()-7*24*60*60*1000).toISOString();
          const historyCutoff=new Date(Date.now()-90*24*60*60*1000).toISOString();
          const [playerCleanup,clanCleanup]=await Promise.all([
            fetch(base+"/player_snapshots?clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=lt."+encodeURIComponent(playerCutoff),{method:"DELETE",headers:{...dbHeaders,Prefer:"return=minimal"}}),
            fetch(base+"/clan_snapshots?clan_tag=eq."+encodeURIComponent(tag)+"&captured_at=lt."+encodeURIComponent(historyCutoff),{method:"DELETE",headers:{...dbHeaders,Prefer:"return=minimal"}})
          ]);
          retentionCleanupOk=[playerCleanup,clanCleanup].every(response=>response.ok);
        }
        await recordResult({tag,ok:playerSnapshotSaved,donated,received,member_count:members.length,player_snapshots_saved:playerSnapshotSaved?snapshotRows.length:0,current_members_saved:playerRows.length,departed_members_saved:departed.length,snapshot_rows_skipped:playerRows.length-snapshotRows.length,retention_cleanup_ok:retentionCleanupOk,previous_checked_at:baseline?.sync_status?.checked_at||null});
      } catch (error) {
        await recordResult({tag,ok:false,error:String(error?.message||"Fetch failed").slice(0,180),detail:String(error?.stack||"").slice(0,1200)});
      }
    };
    // Launch all clans in parallel; apiRequest globally spaces outbound starts.
    // This prevents a slow/maintenance response for one clan from starving later clans.
    await Promise.all(selected.map(clan => processClan(clan)));
    // Finalize only after every approved clan has frozen successfully.
    // The database RPC validates completeness and performs archive replacement
    // plus season settings update in one transaction. Failed clans can retry
    // on later cron runs; there is intentionally no short post-boundary cutoff.
    const isLastBatch=(batchIndex+1)*batchSize>=approved.length;
    if(isLastBatch&&seasonEnded){
      const frozenRes=await fetch(base+"/cod_season_freeze_status?select=clan_tag&season_key=eq."+encodeURIComponent(currentSeasonKey)+"&ok=eq.true&limit=100",{headers:dbHeaders});
      if(frozenRes.ok){
        const frozenTags=new Set((await frozenRes.json()).map(row=>cleanTag(row.clan_tag)));
        const allFrozen=approved.every(row=>frozenTags.has(cleanTag(row.tag)));
        if(allFrozen){
          const boundary=new Date(configuredSeasonEndMs).toISOString();
          const nextEnd=nextTournamentReset(configuredSeasonEndMs+1000);
          const nextMonth=new Date(Date.UTC(new Date(boundary).getUTCFullYear(),new Date(boundary).getUTCMonth()+1,1));
          const nextKey="COD-"+nextMonth.getUTCFullYear()+"-"+String(nextMonth.getUTCMonth()+1).padStart(2,"0");
          const finalize=await fetch(base+"/rpc/cod_finalize_season_rollover",{
            method:"POST",headers:{...dbHeaders,Prefer:"return=representation"},
            body:JSON.stringify({p_current_season_key:currentSeasonKey,p_boundary:boundary,p_next_end:nextEnd,p_next_key:nextKey})
          });
          if(!finalize.ok){
            const detail=(await finalize.text()).slice(0,1000);
            console.error("Atomic COD season rollover failed; previous archive retained.",detail);
            return json({ok:false,error:"Season rollover was held safely; the previous archive was not replaced.",detail},502);
          }
        }else{
          console.warn("COD season rollover delayed: not every approved clan has a successful final freeze.",JSON.stringify({frozen:frozenTags.size,total:approved.length}));
        }
      }else{
        console.error("COD season rollover delayed: could not verify final freeze status.");
      }
    }
    return json({
      ok:results.every(r=>r.ok),
      checked:selected.length,
      total:approved.length,
      batch:batchIndex,
      batch_size:batchSize,
      has_more:(batchIndex+1)*batchSize<approved.length,
      saved:results.filter(r=>r.ok).length,
      results,
      completed_at:new Date().toISOString()
    });
  } catch {
    return json({ok:false,error:"Live sync could not reach Supabase."},502);
  }
}
