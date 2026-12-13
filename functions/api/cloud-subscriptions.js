import { verifyAdminToken } from "./admin-auth.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" }
});
const publishableKey = "sb_publishable_1PZBuUM8l50Kvr4MCZG5Jg_AG2v911a";

function base(env) {
  return String(env.SUPABASE_URL || "").replace(/\/$/, "") + "/rest/v1";
}
function headers(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...extra };
}
async function rest(env, path, options = {}) {
  const response = await fetch(base(env) + "/" + path, {
    ...options,
    headers: headers(env, options.headers || {}),
    cache: "no-store"
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) throw new Error(typeof data === "string" ? data : (data?.message || data?.hint || "Database request failed."));
  return data;
}
function validUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

export async function onRequest({ request, env }) {
  try {
    const admin = await verifyAdminToken(request, env);
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return json({ ok: false, error: "COD Cloud database is not configured." }, 503);
    }

    if (request.method === "GET") {
      const [profiles, plans, usage, subscriptions, payments] = await Promise.all([
        rest(env, "cod_cloud_profiles?select=user_id,email,created_at&order=created_at.desc&limit=500"),
        rest(env, "cod_cloud_plans?select=id,name,price_inr,max_ids,duration_days,is_active,created_at&order=created_at.desc"),
        rest(env, "cod_cloud_usage?select=user_id,stored_id_count,updated_at&limit=500"),
        rest(env, "cod_cloud_subscriptions?select=id,user_id,plan_id,max_ids,starts_at,expires_at,status,amount_paid_inr,payment_id,created_by,created_at&order=created_at.desc&limit=500"),
        rest(env, "cod_cloud_payments?select=id,user_id,plan_id,amount_inr,method,status,reference,admin_note,reviewed_by,reviewed_at,created_at&order=created_at.desc&limit=200")
      ]);
      const usageByUser = new Map(usage.map(row => [row.user_id, row]));
      const planById = new Map(plans.map(row => [row.id, row]));
      const now = Date.now();
      const users = profiles.map(profile => {
        const sub = subscriptions.find(row => row.user_id === profile.user_id &&
          row.status === "active" && new Date(row.starts_at).getTime() <= now &&
          new Date(row.expires_at).getTime() > now);
        const count = usageByUser.get(profile.user_id)?.stored_id_count || 0;
        return {
          user_id: profile.user_id,
          email: profile.email,
          joined_at: profile.created_at,
          stored_id_count: count,
          max_ids: sub?.max_ids || 0,
          expires_at: sub?.expires_at || null,
          subscription_status: sub ? "active" : "inactive",
          plan_name: sub?.plan_id ? (planById.get(sub.plan_id)?.name || "Custom") : (sub ? "Custom" : "No plan"),
          amount_paid_inr: sub?.amount_paid_inr || 0
        };
      });
      return json({ ok: true, admin: admin.username, users, plans, subscriptions, payments });
    }

    if (request.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);
    const body = await request.json();
    const action = String(body.action || "");

    if (action === "create-plan") {
      const name = String(body.name || "").trim().slice(0, 60);
      const price = Number(body.price_inr);
      const maxIds = Number(body.max_ids);
      const duration = body.duration_days === "" || body.duration_days == null ? null : Number(body.duration_days);
      if (name.length < 2 || !Number.isSafeInteger(price) || price < 0 ||
          !Number.isSafeInteger(maxIds) || maxIds < 1 || maxIds > 100000 ||
          (duration !== null && (!Number.isSafeInteger(duration) || duration < 1 || duration > 3650))) {
        return json({ ok: false, error: "Enter a valid plan name, price, ID limit and duration." }, 400);
      }
      const rows = await rest(env, "cod_cloud_plans", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ name, price_inr: price, max_ids: maxIds, duration_days: duration, is_active: true })
      });
      return json({ ok: true, plan: rows[0] });
    }

    if (action === "toggle-plan") {
      if (!validUuid(body.plan_id)) return json({ ok: false, error: "Invalid plan." }, 400);
      const rows = await rest(env, "cod_cloud_plans?id=eq." + body.plan_id, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ is_active: body.is_active === true })
      });
      if (!rows.length) return json({ ok: false, error: "Plan not found." }, 404);
      return json({ ok: true, plan: rows[0] });
    }

    if (action === "grant-subscription") {
      if (!validUuid(body.user_id)) return json({ ok: false, error: "Select a valid app user." }, 400);
      if (body.manual_payment_confirmed !== true) {
        return json({ ok: false, error: "Confirm that you manually checked the payment before activating access." }, 400);
      }
      const start = body.starts_at ? new Date(body.starts_at) : new Date();
      if (!Number.isFinite(start.getTime())) return json({ ok: false, error: "Invalid subscription start date." }, 400);
      let planId = body.plan_id ? String(body.plan_id) : null;
      let maxIds = Number(body.max_ids);
      let expiry;
      let amount = Number(body.amount_inr);
      if (planId) {
        if (!validUuid(planId)) return json({ ok: false, error: "Invalid plan." }, 400);
        const found = await rest(env, "cod_cloud_plans?id=eq." + planId + "&is_active=eq.true&select=id,max_ids,price_inr,duration_days");
        if (!found.length) return json({ ok: false, error: "Selected plan is not active." }, 400);
        maxIds = Number.isSafeInteger(maxIds) && maxIds > 0 ? maxIds : found[0].max_ids;
        amount = body.amount_inr !== undefined && body.amount_inr !== null && body.amount_inr !== "" && Number.isSafeInteger(amount) && amount >= 0 ? amount : found[0].price_inr;
        if (found[0].duration_days) {
          expiry = new Date(start.getTime() + found[0].duration_days * 86400000);
        } else {
          expiry = new Date(body.expires_at || "");
        }
      } else {
        expiry = new Date(body.expires_at || "");
      }
      if (!Number.isSafeInteger(maxIds) || maxIds < 1 || maxIds > 100000 ||
          !Number.isSafeInteger(amount) || amount < 0 ||
          !Number.isFinite(expiry.getTime()) || expiry.getTime() <= start.getTime()) {
        return json({ ok: false, error: "Choose a valid ID limit, payment amount and future expiry date." }, 400);
      }
      const result = await rest(env, "rpc/cod_cloud_admin_grant_subscription", {
        method: "POST",
        body: JSON.stringify({
          p_user_id: body.user_id,
          p_plan_id: planId,
          p_max_ids: maxIds,
          p_starts_at: start.toISOString(),
          p_expires_at: expiry.toISOString(),
          p_amount_inr: amount,
          p_reference: String(body.payment_reference || "").slice(0, 160),
          p_admin_note: String(body.admin_note || "").slice(0, 500),
          p_admin_username: admin.username
        })
      });
      return json({ ok: true, result, message: "Manual payment recorded as verified and subscription activated." });
    }

    if (action === "update-limit") {
      if (!validUuid(body.subscription_id)) return json({ ok: false, error: "Invalid subscription." }, 400);
      const maxIds = Number(body.max_ids);
      if (!Number.isSafeInteger(maxIds) || maxIds < 1 || maxIds > 100000) {
        return json({ ok: false, error: "ID limit must be between 1 and 100000." }, 400);
      }
      const rows = await rest(env, "cod_cloud_subscriptions?id=eq." + body.subscription_id + "&status=eq.active", {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ max_ids: maxIds })
      });
      if (!rows.length) return json({ ok: false, error: "Active subscription not found." }, 404);
      return json({ ok: true, subscription: rows[0] });
    }

    if (action === "suspend") {
      if (!validUuid(body.subscription_id)) return json({ ok: false, error: "Invalid subscription." }, 400);
      const rows = await rest(env, "cod_cloud_subscriptions?id=eq." + body.subscription_id + "&status=eq.active", {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "suspended" })
      });
      if (!rows.length) return json({ ok: false, error: "Active subscription not found." }, 404);
      return json({ ok: true });
    }

    return json({ ok: false, error: "Unknown COD Cloud subscription action." }, 400);
  } catch (error) {
    return json({ ok: false, error: error?.message || "COD Cloud subscription request failed." }, 401);
  }
}
