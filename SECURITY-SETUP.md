# COD Security Operations Checklist

This project uses Cloudflare Pages Functions and Supabase. These steps complement the security headers, database grants, and short public-API cache policy in the repository.

## Cloudflare Dashboard (manual owner action required)

Open the Cloudflare dashboard and select the zone that serves the COD custom domain. If COD is only on a `pages.dev` hostname, check the Pages project's available Security controls and confirm which WAF/rate-limit features the plan supports.

1. **Security → Settings**: enable **Bot Fight Mode** if available on the plan.
2. **Security → WAF → Managed rules**: enable Cloudflare Managed Ruleset. Keep default sensitivity initially and review events before increasing sensitivity.
3. **Security → WAF → Rate limiting rules**: scope every rule to the COD hostname and create separate rules:
   - **Public API GET**: expression `http.request.method eq "GET" and starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/admin") and http.request.uri.path ne "/api/sync-clans"`; threshold **120 requests per 60 seconds per IP**; action **Block** for **60 seconds**.
   - **Clan request POST**: expression `http.request.method eq "POST" and http.request.uri.path eq "/api/clan-requests"`; threshold **5 requests per 10 minutes per IP**; action **Block** for **10 minutes**.
   - **Admin authentication POST**: expression `http.request.method eq "POST" and http.request.uri.path eq "/api/admin-auth"`; threshold **20 requests per 10 minutes per IP**; action **Block** for **10 minutes**. This endpoint also handles session checks and logout, so keep the threshold high enough for normal admin use.
   - **Admin reset POST**: expression `http.request.method eq "POST" and http.request.uri.path eq "/api/admin-reset"`; threshold **3 requests per 15 minutes per IP**; action **Block** for **15 minutes**.
   - **Admin gate POST**: expression `http.request.method eq "POST" and http.request.uri.path eq "/api/admin-gate"`; threshold **10 requests per 10 minutes per IP**; action **Block** for **10 minutes**.
   - Keep `/api/sync-clans` out of public rate-limit rules so the scheduled one-minute sync is not interrupted. Do not apply the generic public GET rule to admin routes.
4. **Security → Events**: inspect WAF and rate-limit events after enabling rules. If legitimate visitors or the admin are blocked, tune thresholds using observed traffic rather than disabling all protection.
5. **DDoS**: leave Cloudflare's automatic DDoS protections enabled. Do not add broad IP blocks without reviewing event details.

These rules are dashboard configuration, not application code. Saving this checklist to GitHub does not activate them. Confirm that Cloudflare offers the selected rule features on the COD zone/plan and verify each rule in Security Events after activation.

## Supabase checks

- COD server functions use the server-side service-role key; never put it in browser JavaScript.
- Public and authenticated table grants were revoked for the listed COD data tables. Pages Functions continue using the service-role key on the server.
- RLS remains enabled on the tables identified by the Supabase advisor. The advisor may still report "RLS enabled, no policy" as informational; do not add permissive policies just to silence that finding.
- Re-run Supabase Security Advisor after future schema changes. Keep database backups/PITR enabled if the current Supabase plan supports it, and periodically export a backup to a separate trusted location.

## Repository protections now present

- `public/_headers` adds baseline browser security headers and a restrictive Content Security Policy.
- Public read APIs use short `max-age=5, s-maxage=15, stale-while-revalidate=30` caching to reduce repeated origin/database work while keeping data reasonably fresh.
- Admin login uses signed sessions and stores password hashes server-side. Cloudflare edge rate limiting is still required to protect the login and reset endpoints against repeated requests.

## Important limitations

No configuration makes a public website completely attack-proof. Cloudflare WAF, Bot Fight Mode, and rate-limit rules must be enabled and verified in the dashboard. After deployment, verify the response headers and test normal clan search, clan details, player rankings, season history, admin login, and clan request flows.
