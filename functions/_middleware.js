import { verifyAdminToken } from "./api/admin-auth.js";

const ADMIN_PATH = "/cod-control-7x9-private-4m2q.html";
const STATIC_EXT = /\.(?:css|js|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|map|webmanifest)$/i;

// Cache the small access-settings row per Pages isolate for 5 minutes.
// Maintenance changes therefore propagate within at most 5 minutes per isolate.
let siteSettingsCache = { expiresAt: 0, value: null };

function maintenancePage(message, unavailable=false) {
  const safe = String(message || "We are performing a scheduled update. Please check back soon.")
    .replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#080c14"><meta name="robots" content="noindex,nofollow"><title>COD · Maintenance</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:22px;background:radial-gradient(ellipse at 50% 0,#123c59 0,transparent 55%),#070c14;color:#eaf6ff;font-family:system-ui,-apple-system,Segoe UI,sans-serif}.card{width:min(480px,100%);padding:32px 24px;text-align:center;border:1px solid #245276;border-radius:22px;background:linear-gradient(145deg,#142438,#0b1522);box-shadow:0 18px 60px #0008}.mark{width:64px;height:64px;margin:0 auto 18px;display:grid;place-items:center;border-radius:18px;background:#0b3551;border:1px solid #2b9bd4;color:#6bd5ff;font-size:30px}.eyebrow{font-size:10px;letter-spacing:.22em;color:#58c8fa;font-weight:800}h1{font-size:25px;margin:10px 0}p{color:#a9bfd2;line-height:1.7;font-size:14px}.line{height:3px;width:54px;margin:22px auto 0;border-radius:4px;background:linear-gradient(90deg,#148dd0,#62d9ff)}</style></head><body><main class="card"><div class="mark">◷</div><div class="eyebrow">CLASH OF DONATIONS</div><h1>${unavailable?"Temporarily unavailable":"We’ll be back soon"}</h1><p>${safe}</p><div class="line"></div></main></body></html>`, {
    status: unavailable ? 503 : 503,
    headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Retry-After":"300","X-Robots-Tag":"noindex,nofollow"}
  });
}

export async function onRequest({request,env,next}) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Reject common secret-file and server-probe scans before any access-settings lookup.
  // These paths are not part of COD; keep legitimate /.well-known routes untouched.
  const pathParts = path.split("/").filter(Boolean);
  const blockedProbe = pathParts.some(part =>
    /^\.env(?:\.[^/]+)?$/i.test(part) ||
    [".git", ".svn", "wp-admin", "wp-includes"].includes(part.toLowerCase())
  ) || /(?:wp-login|php-info|phpinfo|info|server-status)\.php$/i.test(path);
  if (blockedProbe.test(path) || path === "/api/config") {
    return new Response("Not found", { status:404, headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"} });
  }

  // Isolated branch preview only: allow the COD Cloud preview to render even when
  // Preview-specific access settings have not yet been configured. This exact host
  // check never applies to clashofdonations.com or other deployments. API handlers
  // still enforce their own administrator authentication.
  if (url.hostname.toLowerCase() !== "clashofdonations.com" && url.hostname.toLowerCase() !== "www.clashofdonations.com" && env.CF_PAGES_BRANCH && env.CF_PAGES_BRANCH !== "main") return next();

  // Public crawler files must bypass site-access middleware and be served as their original file types.
  if (path === "/sitemap.xml" || path === "/robots.txt") return next();

  // The private admin page and its static assets must remain reachable while locked.
  if (path === ADMIN_PATH || STATIC_EXT.test(path) || path === "/favicon.ico") return next();

  // Keep the login endpoint reachable so the administrator can authenticate.
  if (path === "/api/admin-auth") return next();

  // The trusted scheduled sync validates this secret again inside its handler.
  // Bypass the general site-settings lookup to avoid one duplicate read per batch isolate.
  if (path === "/api/sync-clans" && env.COD_SYNC_SECRET && request.headers.get("Authorization") === "Bearer " + env.COD_SYNC_SECRET) return next();

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    if (path.startsWith("/api/")) return Response.json({ok:false,error:"Site access status is unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
    return maintenancePage("COD is temporarily unavailable while we verify site access.",true);
  }

  try {

    let settings = siteSettingsCache.expiresAt > Date.now() ? siteSettingsCache.value : null;
    if (!settings) {
      // Share the small public access-settings result across requests in the same Cloudflare edge location.
      // Maintenance changes propagate within at most 5 minutes.
      const edgeKey = new Request(new URL("/__cod_internal/site-access-settings", request.url).toString(), { method:"GET" });
      let edgeResponse = null;
      try { edgeResponse = await caches.default.match(edgeKey); } catch {}
      if (edgeResponse) {
        settings = await edgeResponse.json();
      } else {
        const endpoint = env.SUPABASE_URL.replace(/\/$/,"") + "/rest/v1/cod_site_settings?id=eq.1&select=maintenance_mode,maintenance_message";
        const response = await fetch(endpoint,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json"}});
        if (!response.ok) throw new Error("Could not read site access settings.");
        const rows = await response.json();
        settings = rows[0] || {};
        try {
          await caches.default.put(edgeKey, new Response(JSON.stringify(settings), {
            headers:{"Content-Type":"application/json","Cache-Control":"public, max-age=300"}
          }));
        } catch {}
      }
      siteSettingsCache = { value: settings, expiresAt: Date.now() + 300000 };
    }
    if (settings.maintenance_mode !== true) return next();

    // While locked, only a valid administrator session may reach the site or APIs.
    try {
      await verifyAdminToken(request,env);
      return next();
    } catch {}

    if (path.startsWith("/api/")) {
      return Response.json({ok:false,locked:true,error:"COD is temporarily locked for maintenance. Admin access only."},{status:503,headers:{"Cache-Control":"no-store","Retry-After":"300"}});
    }
    return maintenancePage(settings.maintenance_message,false);
  } catch {
    if (path.startsWith("/api/")) return Response.json({ok:false,error:"Site access check failed."},{status:503,headers:{"Cache-Control":"no-store"}});
    return maintenancePage("COD is temporarily unavailable while we verify site access.",true);
  }
}
