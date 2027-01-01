// Scheduled COD live-data collector. Invoke only from the trusted scheduler.
const API_BASE = "https://cocproxy.royaleapi.dev/v1";
const json = (body, status=200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const cleanTag = value => String(value || "").trim().toUpperCase();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let nextApiSlot = 0;
let blockedUntil = 0;
const apiRequest = async (url, token, diagnostics) => {
  for (let attempt=0; attempt<3; attempt++) {
    const now = Date.now();
    const slot = Math.max(now, nextApiSlot, blockedUntil);
    nextApiSlot = slot + 1200;
    if (slot > now) await wait(slot-now);
    const apiStartedAt = Date.now();
    const response = await fetch(url, {
      headers: { Authorization:"Bearer "+token, Accept:"application/json" }
    });
    diagnostics.api_requests++;
    diagnostics.api_elapsed_ms += Date.now() - apiStartedAt;
    diagnostics.api_statuses[response.status] = (diagnostics.api_statuses[response.status] || 0) + 1;
    // A 503 maintenance response is not a token/rate-limit failure.
    // Do not sleep/retry here: return immediately so later clans are still checked.
    if (response.status === 503) return response;
    if (response.status !== 429 && response.status < 500) return response;
    if (attempt === 2) return response;
    diagnostics.api_retries++;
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
  const syncStartedAt = Date.now();
  const diagnostics = { api_requests:0, api_retries:0, api_statuses:{}, api_elapsed_ms:0 };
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
    // Once the configured boundary has passed, never ingest reset/new-season API
    // counters under the previous season key. Finalize only from verified
    // pre-boundary freezes; otherwise remain safely pending for operator review.
    if (seasonEnded) {
      if (internalBatch) return json({ok:false,pending:true,error:"Season boundary passed; waiting for parent rollover."},409);
      const frozenRes = await fetch(base + "/cod_season_freeze_status?select=clan_tag&season_key=eq." + encodeURIComponent(currentSeasonKey) + "&ok=eq.true&limit=100", { headers: dbHeaders });
      if (!frozenRes.ok) return json({ok:false,error:"Could not verify completed season freezes."},502);
      const frozenTags = new Set((await frozenRes.json()).map(row => cleanTag(row.clan_tag)));
      const allFrozen = approved.length > 0 && approved.every(row => frozenTags.has(cleanTag(row.tag)));
      if (!allFrozen) return json({ok:false,pending:true,freeze_count:frozenTags.size,total:approved.length,error:"Season rollover is waiting for every clan's verified pre-boundary snapshot. No post-boundary counters were ingested."},409);
      const boundary = new Date(configuredSeasonEndMs).toISOString();
      const afterBoundary = configuredSeasonEndMs + 1000;
      const resetDate = new Date(afterBoundary);
      let resetYear = resetDate.getUTCFullYear();
      let resetMonth = resetDate.getUTCMonth();
      let nextEndMs = Date.UTC(resetYear, resetMonth, 28, 5, 0, 0);
      if (nextEndMs <= afterBoundary) nextEndMs = Date.UTC(resetYear, resetMonth + 1, 28, 5, 0, 0);
      const nextMonth = new Date(Date.UTC(new Date(boundary).getUTCFullYear(), new Date(boundary).getUTCMonth() + 1, 1));
      const nextKey = "COD-" + nextMonth.getUTCFullYear() + "-" + String(nextMonth.getUTCMonth() + 1).padStart(2, "0");
      const finalized = await fetch(base + "/rpc/cod_finalize_season_rollover", {
        method:"POST",
        headers:{...dbHeaders,Prefer:"return=representation"},
        body:JSON.stringify({p_current_season_key:currentSeasonKey,p_boundary:boundary,p_next_end:new Date(nextEndMs).toISOString(),p_next_key:nextKey})
      });
      if (!finalized.ok) return json({ok:false,error:"Season rollover finalization failed safely.",detail:(await finalized.text()).slice(0,1000)},502);
      return json({ok:true,rolled_over:true,rollover:await finalized.json(),completed_at:new Date().toISOString()});
    }
    // Backward-compatible orchestrator: the already-deployed Cron Worker calls
    // this endpoint without a batch parameter. Fan out into small independent
    // Pages Function invocations so each stays below the Free subrequest cap.
    const batchSize = 4;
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
            results:combined.results,
            duration_ms:Date.now()-syncStartedAt,
            diagnostics
          },502);
        }
        combined.checked += Number(payload.checked)||0;
        combined.saved += Number(payload.saved)||0;
        combined.results.push(...payload.results);
        diagnostics.api_requests += Number(payload.diagnostics?.api_requests)||0;
        diagnostics.api_retries += Number(payload.diagnostics?.api_retries)||0;
        diagnostics.api_elapsed_ms += Number(payload.diagnostics?.api_elapsed_ms)||0;
        for (const [status,count] of Object.entries(payload.diagnostics?.api_statuses||{})) {
          diagnostics.api_statuses[status]=(diagnostics.api_statuses[status]||0)+Number(count||0);
        }
      }
      // Parent-level rollover recovery: the final child batch can occasionally
      // finish its sync before the end boundary, or its finalization attempt can
      // be skipped by a transient scheduler/runtime issue. Re-check once after
      // every child batch has completed, then finalize only if the same season
      // is still active and every approved clan has a verified freeze.
      let rolloverRecovery = null;
      if (seasonEnded && approved.length > 0) {
        const settingsCheck = await fetch(base + "/cod_site_settings?id=eq.1&select=season_key,season_end_at", { headers: dbHeaders });
        if (settingsCheck.ok) {
          const latestSettings = (await settingsCheck.json())[0] || {};
          const latestEndMs = new Date(latestSettings.season_end_at || "").getTime();
          if (latestSettings.season_key === currentSeasonKey && Number.isFinite(latestEndMs) && latestEndMs <= Date.now()) {
            const frozenCheck = await fetch(base + "/cod_season_freeze_status?select=clan_tag&season_key=eq." + encodeURIComponent(currentSeasonKey) + "&ok=eq.true&limit=100", { headers: dbHeaders });
            if (frozenCheck.ok) {
              const frozenTags = new Set((await frozenCheck.json()).map(row => cleanTag(row.clan_tag)));
              const allFrozen = approved.every(row => frozenTags.has(cleanTag(row.tag)));
              if (allFrozen) {
                const boundary = new Date(latestEndMs).toISOString();
                const afterBoundary = latestEndMs + 1000;
                const resetDate = new Date(afterBoundary);
                let resetYear = resetDate.getUTCFullYear();
                let resetMonth = resetDate.getUTCMonth();
                let nextEndMs = Date.UTC(resetYear, resetMonth, 28, 5, 0, 0);
                if (nextEndMs <= afterBoundary) nextEndMs = Date.UTC(resetYear, resetMonth + 1, 28, 5, 0, 0);
                const nextMonth = new Date(Date.UTC(new Date(boundary).getUTCFullYear(), new Date(boundary).getUTCMonth() + 1, 1));
                const nextKey = "COD-" + nextMonth.getUTCFullYear() + "-" + String(nextMonth.getUTCMonth() + 1).padStart(2, "0");
                const recovered = await fetch(base + "/rpc/cod_finalize_season_rollover", {
                  method: "POST",
                  headers: { ...dbHeaders, Prefer: "return=representation" },
                  body: JSON.stringify({
                    p_current_season_key: currentSeasonKey,
                    p_boundary: boundary,
                    p_next_end: new Date(nextEndMs).toISOString(),
                    p_next_key: nextKey
                  })
                });
                if (!recovered.ok) {
                  const detail = (await recovered.text()).slice(0, 1000);
                  console.error("Parent-level COD season rollover recovery failed.", detail);
                  return json({ ok:false, error:"Season rollover is safely waiting for a verified retry.", detail }, 502);
                }
                rolloverRecovery = await recovered.json();
              } else {
                rolloverRecovery = { pending:true, frozen:frozenTags.size, total:approved.length };
              }
            }
          }
        }
      }
      return json({
        ok:combined.results.every(item=>item.ok===true),
        checked:combined.checked,
        total:approved.length,
        saved:combined.saved,
        batches:batchCount,
        rollover_recovery:rolloverRecovery,
        results:combined.results,
        duration_ms:Date.now()-syncStartedAt,
        diagnostics,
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
      // Persist each poll heartbeat so the public API can report the real
      // one-minute refresh time even when donation values remain unchanged.
      const shouldPersist=true;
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
    // Fetch official clan data first, then ingest all valid clans in one RPC.
    const prepared = await Promise.all(selected.map(async (row) => {
      const tag = cleanTag(row.tag);
      if (!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)) return {tag, error:"Invalid clan tag"};
      try {
        const upstream = await apiRequest(API_BASE + "/clans/" + encodeURIComponent(tag), env.COC_API_TOKEN, diagnostics);
        if (!upstream.ok) return {tag,error:"Official API returned HTTP "+upstream.status,http_status:upstream.status,detail:(await upstream.text()).slice(0,180)};
        const clan = await upstream.json();
        const observedAt = new Date().toISOString();
        const members = Array.isArray(clan.memberList) ? clan.memberList : [];
        const reportedMembers = Number(clan.members);
        if (!members.length || (Number.isFinite(reportedMembers) && reportedMembers > 0 && members.length !== reportedMembers))
          return {tag,error:"Upstream roster was empty or incomplete; previous member records were preserved."};
        const donated = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donations)||0),0);
        const received = members.reduce((sum,m)=>sum+Math.max(0,Number(m.donationsReceived)||0),0);
        const leader = members.find(m=>m.role==="leader");
        const profile = {
          name:String(clan.name||""), leader_name:String(leader?.name||""),
          leader_player_tag:cleanTag(leader?.tag||"")||null,
          description:String(clan.description||""),
          badge_url:clan.badgeUrls?.medium||clan.badgeUrls?.small||null
        };
        const memberCount=Number(clan.members)||members.length;
        const playerRows=members.filter(m=>m.tag).map(m=>({
          player_tag:cleanTag(m.tag),player_name:String(m.name||""),
          exp_level:Math.max(0,Number(m.expLevel)||0),
          town_hall_level:m.townHallLevel===null||m.townHallLevel===undefined||!Number.isInteger(Number(m.townHallLevel))||Number(m.townHallLevel)<1||Number(m.townHallLevel)>19?null:Number(m.townHallLevel),
          donations:Math.max(0,Number(m.donations)||0),
          donations_received:Math.max(0,Number(m.donationsReceived)||0)
        }));
        return {tag,clan,leader,donated,received,memberCount,playerRows,profile,
          ingestItem:{p_clan_tag:tag,p_season_key:currentSeasonKey,p_clan_profile:profile,p_observed_at:observedAt,
            p_donated:donated,p_received:received,p_member_count:memberCount,p_player_rows:playerRows,p_dry_run:false}};
      } catch(error) {
        return {tag,error:String(error?.message||"Fetch failed").slice(0,180),detail:String(error?.stack||"").slice(0,1200)};
      }
    }));
    for (const item of prepared.filter(x=>x.error)) {
      await recordResult({tag:item.tag,ok:false,error:item.error,http_status:item.http_status,detail:item.detail});
    }
    const validPrepared=prepared.filter(x=>x.ingestItem);
    let batchResults=[];
    if(validPrepared.length){
      const batchRes=await fetch(base+"/rpc/cod_sync_ingest_batch",{
        method:"POST",headers:{...dbHeaders,Prefer:"return=representation"},
        body:JSON.stringify({p_items:validPrepared.map(x=>x.ingestItem)})
      });
      if(!batchRes.ok){
        const detail=(await batchRes.text()).slice(0,1200);
        for(const item of validPrepared) await recordResult({tag:item.tag,ok:false,error:"Batched database ingestion failed; previous records were preserved.",http_status:batchRes.status,detail});
      }else{
        const batchPayload=await batchRes.json();
        batchResults=Array.isArray(batchPayload)?batchPayload:(Array.isArray(batchPayload?.results)?batchPayload.results:[]);
        const byTag=new Map(batchResults.map(x=>[cleanTag(x.clan_tag||x.tag),x]));
        for(const item of validPrepared){
          const result=byTag.get(item.tag);
          if(!result||result.ok!==true||!result.ingest||result.ingest.dry_run!==false){
            await recordResult({tag:item.tag,ok:false,error:result?.error||"Batched ingestion returned an unexpected result.",http_status:result?.http_status,detail:result?.detail||""});
            continue;
          }
          const ingest=result.ingest;
          const seasonEndMs=new Date(seasonSettings.season_end_at).getTime();
          const freezeNow=Date.now();
          const freezeWindowOpen=Number.isFinite(seasonEndMs)&&freezeNow>=seasonEndMs-5*60*1000&&freezeNow<seasonEndMs;
          if(freezeWindowOpen){
            const freezeCheck=await fetch(base+"/cod_season_freeze_status?select=season_key,clan_tag&season_key=eq."+encodeURIComponent(currentSeasonKey)+"&clan_tag=eq."+encodeURIComponent(item.tag)+"&ok=eq.true&limit=1",{headers:dbHeaders});
            if(!freezeCheck.ok){await recordResult({tag:item.tag,ok:false,error:"Could not check whether this clan's season snapshot is already frozen.",http_status:freezeCheck.status});continue;}
            const alreadyFrozen=(await freezeCheck.json()).length>0;
            if(!alreadyFrozen){
              // Require a complete current roster baseline before freezing. Failed reads are retried by the next minute's scheduled sync.
              const [baselineRes,seasonTotalsRes]=await Promise.all([
                fetch(base+"/cod_current_members?select=player_tag,donations_at_join,received_at_join&clan_tag=eq."+encodeURIComponent(item.tag),{headers:dbHeaders,signal:AbortSignal.timeout(8000)}),
                fetch(base+"/rpc/cod_season_clan_totals",{method:"POST",headers:{...dbHeaders,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(8000)})
              ]);
              if(!baselineRes.ok){await recordResult({tag:item.tag,ok:false,error:"Could not load season baselines for the final player snapshot.",http_status:baselineRes.status});continue;}
              if(!seasonTotalsRes.ok){await recordResult({tag:item.tag,ok:false,error:"Could not calculate final season clan totals.",http_status:seasonTotalsRes.status});continue;}
              const baselineRows=await baselineRes.json();
              const baselineByTag=new Map(baselineRows.map(row=>[cleanTag(row.player_tag),row]));
              if(item.playerRows.some(member=>!baselineByTag.has(cleanTag(member.player_tag)))){
                await recordResult({tag:item.tag,ok:false,error:"Final season snapshot is waiting for a complete player baseline."});continue;
              }
              const totalsRows=await seasonTotalsRes.json();
              const seasonTotal=Array.isArray(totalsRows)?totalsRows.find(row=>cleanTag(row.clan_tag)===item.tag):null;
              if(!seasonTotal){await recordResult({tag:item.tag,ok:false,error:"Final season clan total is missing; retrying."});continue;}
              const frozenAt=new Date().toISOString();
              const summaryRows=item.playerRows.map(member=>{
                const baseline=baselineByTag.get(cleanTag(member.player_tag));
                const donated=Number(member.donations)||0,received=Number(member.donations_received)||0;
                const joinedDonated=Number(baseline.donations_at_join),joinedReceived=Number(baseline.received_at_join);
                // Supercell counters are season-to-date totals; preserve the full
                // current-season values in the verified season archive.
                return {season_key:currentSeasonKey,clan_tag:item.tag,player_tag:member.player_tag,player_name:member.player_name,
                  exp_level:member.exp_level,town_hall_level:member.town_hall_level,
                  donations:Math.max(0,donated),
                  donations_received:Math.max(0,received),
                  captured_at:frozenAt};
              });
              const summarySave=await fetch(base+"/cod_season_player_latest?on_conflict=season_key,clan_tag,player_tag",{method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(summaryRows)});
              if(!summarySave.ok){await recordResult({tag:item.tag,ok:false,error:"Final season player snapshot could not be saved.",http_status:summarySave.status,detail:(await summarySave.text()).slice(0,800)});continue;}
              const finalClanSave=await fetch(base+"/cod_season_clan_latest?on_conflict=season_key,clan_tag",{method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({clan_tag:item.tag,season_key:currentSeasonKey,clan_rank:null,clan_name:String(item.clan.name||""),leader_name:String(item.leader?.name||""),badge_url:item.clan.badgeUrls?.medium||item.clan.badgeUrls?.small||null,donated:Number(seasonTotal.donated)||0,received:Number(seasonTotal.received)||0,member_count:item.memberCount,captured_at:frozenAt})});
              if(!finalClanSave.ok){await recordResult({tag:item.tag,ok:false,error:"Final season player data saved, but final clan snapshot failed.",http_status:finalClanSave.status,detail:(await finalClanSave.text()).slice(0,800)});continue;}
              const freezeMark=await fetch(base+"/cod_season_freeze_status?on_conflict=season_key,clan_tag",{method:"POST",headers:{...dbHeaders,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({season_key:currentSeasonKey,clan_tag:item.tag,frozen_at:frozenAt,player_count:summaryRows.length,ok:true})});
              if(!freezeMark.ok){await recordResult({tag:item.tag,ok:false,error:"Final season data saved, but freeze status could not be recorded.",http_status:freezeMark.status,detail:(await freezeMark.text()).slice(0,800)});continue;}
            }
          }
          await recordResult({tag:item.tag,ok:true,donated:item.donated,received:item.received,member_count:item.playerRows.length,
            player_snapshots_saved:Number(ingest.player_snapshots_due)||0,current_members_saved:Number(ingest.current_rows_written)||0,
            departed_members_saved:Number(ingest.departed_to_archive)||0,
            previous_checked_at:ingest.previous_checked_at||null});
        }
      }
    }
    // Keep operational player snapshots for 30 hours. This preserves the previous
    // 10:30 Asia/Kolkata daily baseline through the 03:00 UTC cleanup, plus a
    // safety margin for hourly windows and short sync interruptions. Verified
    // season history is stored separately and is not affected by this retention.
    // The scheduled Worker runs every minute, so run one global cleanup at 03:00 UTC.
    let retentionCleanup={ran:false,ok:true,player_cutoff:null,history_cutoff:null};
    const cleanupTime=new Date();
    if(batchIndex===0&&cleanupTime.getUTCHours()===3&&cleanupTime.getUTCMinutes()===0){
      const playerCutoff=new Date(Date.now()-30*60*60*1000).toISOString();
      const historyCutoff=new Date(Date.now()-90*24*60*60*1000).toISOString();
      const [playerCleanup,clanCleanup]=await Promise.all([
        fetch(base+"/player_snapshots?captured_at=lt."+encodeURIComponent(playerCutoff),{method:"DELETE",headers:{...dbHeaders,Prefer:"return=minimal"}}),
        fetch(base+"/clan_snapshots?captured_at=lt."+encodeURIComponent(historyCutoff),{method:"DELETE",headers:{...dbHeaders,Prefer:"return=minimal"}})
      ]);
      retentionCleanup={ran:true,ok:playerCleanup.ok&&clanCleanup.ok,player_cutoff:playerCutoff,history_cutoff:historyCutoff};
      if(!retentionCleanup.ok)console.error("COD snapshot retention cleanup failed.",JSON.stringify({player_status:playerCleanup.status,clan_status:clanCleanup.status}));
    }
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
      duration_ms:Date.now()-syncStartedAt,
      diagnostics,
      retention_cleanup:retentionCleanup,
      completed_at:new Date().toISOString()
    });
  } catch {
    return json({ok:false,error:"Live sync could not reach Supabase."},502);
  }
}
