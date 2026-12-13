const PUBLISHABLE_KEY = "sb_publishable_1PZBuUM8l50Kvr4MCZG5Jg_AG2v911a";
const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" }
});
function restBase(env) { return String(env.SUPABASE_URL || "").replace(/\/$/, "") + "/rest/v1"; }
async function ownRows(env, table, query) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(restBase(env) + "/" + table + "?" + query, {
    headers: { apikey: key, Authorization: "Bearer " + key, Accept: "application/json" },
    cache: "no-store"
  });
  if (!response.ok) throw new Error("Could not load account subscription.");
  return response.json();
}
export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ ok: false, error: "Method not allowed." }, 405);
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ ok: false, error: "Please sign in to COD Cloud." }, 401);
  }
  try {
    const auth = await fetch(String(env.SUPABASE_URL).replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + token },
      cache: "no-store"
    });
    if (!auth.ok) return json({ ok: false, error: "Your session is invalid or expired." }, 401);
    const user = await auth.json();
    if (!user?.id) return json({ ok: false, error: "Please sign in to COD Cloud." }, 401);
    const id = encodeURIComponent(user.id);
    const [usageRows, subscriptionRows] = await Promise.all([
      ownRows(env, "cod_cloud_usage", "user_id=eq." + id + "&select=stored_id_count"),
      ownRows(env, "cod_cloud_subscriptions", "user_id=eq." + id + "&status=eq.active&starts_at=lte." + encodeURIComponent(new Date().toISOString()) + "&expires_at=gt." + encodeURIComponent(new Date().toISOString()) + "&select=max_ids,starts_at,expires_at,status&order=created_at.desc&limit=1")
    ]);
    const usage = usageRows[0] || { stored_id_count: 0 };
    const subscription = subscriptionRows[0] || null;
    return json({
      ok: true,
      subscription: subscription ? {
        status: "active",
        max_ids: subscription.max_ids,
        starts_at: subscription.starts_at,
        expires_at: subscription.expires_at
      } : { status: "inactive", max_ids: 0, starts_at: null, expires_at: null },
      usage: { stored_id_count: Number(usage.stored_id_count || 0) },
      can_add_id: Boolean(subscription && Number(usage.stored_id_count || 0) < Number(subscription.max_ids))
    });
  } catch (error) {
    return json({ ok: false, error: error?.message || "Could not load COD Cloud account." }, 500);
  }
}
