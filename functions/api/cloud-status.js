import { verifyAdminToken } from "./admin-auth.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" }
});

const countRows = async (base, key, table) => {
  const response = await fetch(`${base}/${table}?select=*`, {
    method: "HEAD",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      Prefer: "count=exact",
      Range: "0-0"
    },
    cache: "no-store"
  });
  if (!response.ok) throw new Error("Could not inspect table " + table);
  const range = response.headers.get("Content-Range") || "";
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
};

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ ok: false, error: "Method not allowed." }, 405);
  try {
    const admin = await verifyAdminToken(request, env);
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return json({ ok: false, error: "COD database connection is not configured." }, 503);
    }
    const started = Date.now();
    const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const tables = [
      "clans",
      "clan_snapshots",
      "player_snapshots",
      "cod_current_members",
      "cod_departed_members",
      "cod_sync_status",
      "cod_season_clan_latest",
      "cod_season_player_latest"
    ];
    const counts = await Promise.all(tables.map(async (table) => [table, await countRows(base, key, table)]));
    const headers = {
      apikey: key,
      Authorization: "Bearer " + key,
      Accept: "application/json"
    };
    const [syncResponse, clanResponse, settingsResponse] = await Promise.all([
      fetch(base + "/cod_sync_status?select=clan_tag,ok,error_code,error_message,checked_at,member_count,player_snapshots_saved,rate_limit_remaining&order=checked_at.desc&limit=100", { headers, cache: "no-store" }),
      fetch(base + "/clans?select=tag,name,approved,removed_at,tracking_started_at&order=name.asc&limit=100", { headers, cache: "no-store" }),
      fetch(base + "/cod_site_settings?id=eq.1&select=season_key,season_start_at,season_end_at,maintenance_mode", { headers, cache: "no-store" })
    ]);
    if (!syncResponse.ok || !clanResponse.ok || !settingsResponse.ok) {
      throw new Error("Could not read COD operational status.");
    }
    const [sync, clans, settingsRows] = await Promise.all([
      syncResponse.json(), clanResponse.json(), settingsResponse.json()
    ]);
    const activeClans = clans.filter(c => c.approved === true && !c.removed_at && c.tracking_started_at);
    return json({
      ok: true,
      service: "COD Cloud",
      admin: admin.username,
      database: "connected",
      databaseLatencyMs: Date.now() - started,
      tableCounts: Object.fromEntries(counts),
      activeClanCount: activeClans.length,
      sync: sync.map(row => ({
        clanTag: row.clan_tag,
        ok: row.ok,
        checkedAt: row.checked_at,
        memberCount: row.member_count,
        snapshotsSaved: row.player_snapshots_saved,
        errorCode: row.error_code,
        errorMessage: row.error_message,
        rateLimitRemaining: row.rate_limit_remaining
      })),
      season: settingsRows[0] || {},
      storage: {
        configured: Boolean(env.COD_CLOUD_STORAGE),
        provider: env.COD_CLOUD_STORAGE ? "Cloudflare R2" : "Not connected",
        note: env.COD_CLOUD_STORAGE ? "R2 binding is available." : "Add the COD_CLOUD_STORAGE R2 binding to the Pages project to enable private object storage."
      },
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    return json({ ok: false, error: error?.message || "Could not load COD Cloud status." }, 401);
  }
}
