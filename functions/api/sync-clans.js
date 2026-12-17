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
      // One database RPC returns the approved clan list and season settings together.
      // This replaces two separate PostgREST requests on every scheduled sync.
      const contextRes=await fetch(base+"/rpc/cod_sync_context",{
        method:"POST",
        headers:{...dbHeaders,Prefer:"return=representation"},
        body:"{}"
      });
      if(!contextRes.ok)return json({ok:false,error:"Could not load COD sync context from Supabase."},502);
      const context=await contextRes.json();
      if(!context||!Array.isArray(context.approved)||!context.seasonSettings||typeof context.seasonSettings!=="object"){
        return json({ok:false,error:"Supabase returned an invalid COD sync context."},502);
      }
      approved=context.approved;
      seasonSettings=context.seasonSettings;
      // Clash of Clans Tournament reset: every month on the 28th at 10:30 Asia/Kolkata.
      // 10:30 IST is 05:00 UTC. Admin may still override the exact end timestamp.
      const nextTournamentReset=(afterMs)=>{
        const d=new Date(afterMs);
        let y=d.getUTCFullYear(),m=d.getUTCMonth();
        let candidate=Date.UTC(y,m,28,5,0,0);
        if(candidate<=afterMs)candidate=Date.UTC(y,m+1,28,5,0,0);
        return new Date(candidate).toISOString();
      }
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
        const playerRows = members.filter(m => m.tag).map(m => ({
          player_tag: cleanTag(m.tag),
          player_name: String(m.name || ""),
          exp_level: Math.max(0, Number(m.expLevel) || 0),
          town_hall_level: m.townHallLevel===null || m.townHallLevel===undefined || !Number.isInteger(Number(m.townHallLevel)) || Number(m.townHallLevel)<1 || Number(m.townHallLevel)>19 ? null : Number(m.townHallLevel),
          donations: Math.max(0, Number(m.donations) || 0),
          donations_received: Math.max(0, Number(m.donationsReceived) || 0)
        }));
        // Database-side ingestion keeps the full existing roster and snapshot
        // baseline inside Postgres; only compact counters return to this Worker.
        const ingestRes = await fetch(base + "/rpc/cod_sync_ingest", {
          method:"POST",
          headers:{...dbHeaders,Prefer:"return=representation"},
          body:JSON.stringify({
            p_clan_tag:tag,
            p_season_key:currentSeasonKey,
            p_clan_profile:update,
            p_donated:donated,
            p_received:received,
            p_member_count:memberCount,
            p_player_rows:playerRows,
            p_dry_run:false
          })
        });
        if (!ingestRes.ok) {
          const detail=(await ingestRes.text()).slice(0,1200);
          await recordResult({tag,ok:false,error:"Database-side sync ingestion failed; existing records were not confirmed updated.",http_status:ingestRes.status,detail});
          return;
        }
        const ingestPayload=await ingestRes.json();
        const ingest=Array.isArray(ingestPayload)?ingestPayload[0]:ingestPayload;
        if (!ingest || ingest.ok!==true || ingest.dry_run!==false) {
          await recordResult({tag,ok:false,error:"Database-side sync ingestion returned an unexpected result.",detail:JSON.stringify(ingest||{}).slice(0,1000)});
          return;
        }
        // Capture Season History once during the five-minute window immediately
        // before season end. Live roster/API sync continues on its normal schedule.
        // A successful freeze is marked per clan, so later cron runs do not recapture it.
        // Never create a late/post-boundary snapshot and label it as the season final.
        const seasonEndMs=new Date(seasonSettings.season_end_at).getTime();
        const freezeNow=Date.now();
        const freezeWindowOpen=Number.isFinite(seasonEndMs)
          && freezeNow>=seasonEndMs-5*60*1000
          && freezeNow<seasonEndMs;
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
              body:JSON.stringify({clan_tag:tag,season_key:currentSeasonKey,clan_rank:null,clan_name:String(clan.name||''),leader_name:String(leader?.name||''),badge_url:clan.badgeUrls?.medium||clan.badgeUrls?.small||null,donated,received,member_count:memberCount,captured_at:frozenAt})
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
        await recordResult({tag,ok:true,donated,received,member_count:members.length,player_snapshots_saved:Number(ingest.player_snapshots_due)||0,current_members_saved:Number(ingest.current_rows_written)||0,departed_members_saved:Number(ingest.departed_to_archive)||0,retention_cleanup_ok:retentionCleanupOk,previous_checked_at:ingest.previous_checked_at||null});
      } catch (error) {
        await recordResult({tag,ok:false,error:String(error?.message||"Fetch failed").slice(0,180),detail:String(error?.stack||"").slice(0,1200)});
      }
    };
    // Launch all clans in parallel; apiRequest globally spaces outbound starts.
    // This prevents a slow/maintenance response for one clan from starving later clans.
    await Promise.all(selected.map(clan => processClan(clan)));
    // Finalize only after the season has ended and every approved clan has
    // a successful pre-boundary freeze. Missing/failed freezes block rollover
    // rather than silently recording a late snapshot as the final season data.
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
