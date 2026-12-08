# COD Security Operations Checklist

This project uses Cloudflare Pages Functions and Supabase. These steps complement the security headers, database grants, and short public-API cache policy in the repository.

## Cloudflare Dashboard (manual owner action required)

Open the Cloudflare dashboard and select the zone that serves the COD custom domain (if the site is only on `pages.dev`, select the Pages project and its available Security controls).

1. **Security → Settings**: enable **Bot Fight Mode** if available on the plan.
2. **Security → WAF → Managed rules**: enable Cloudflare Managed Ruleset. Keep the default sensitivity initially; review events before increasing sensitivity.
3. **Security → WAF → Rate limiting rules**: create these rules, scoped to the COD hostname:
   - **Public API GET**: expression `http.request.method eq "GET" and starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/admin") and http.request.uri.path ne "/api/sync-clans"`; threshold **120 requests per 60 seconds per IP**; action **Block** for **60 seconds**.
   - **Clan request POST**: expression `http.request.method eq "POST" and http.request.uri.path eq "/api/clan-requests"`; threshold **5 requests per 10 minutes per IP**; action **Block** for **10 minutes**.
   - Do not put `/api/admin-auth`, other admin endpoints, or the scheduled `/api/sync-clans` endpoint under the public API rule. Admin security is intentionally out of scope for this change.
4. **Security → Events**: inspect WAF and rate-limit events after enabling rules. If real visitors are blocked, tune thresholds based on observed traffic rather than disabling all protection.
5. **DDoS**: leave Cloudflare's automatic DDoS protections enabled. Do not add broad IP blocks without reviewing the event details.

## Supabase checks

- COD server functions use the server-side service-role key; never put it in browser JavaScript.
- Public and authenticated table grants were revoked for the listed COD data tables. The Pages Functions continue using the service-role key on the server.
- RLS remains enabled on the tables identified by the Supabase advisor. The advisor may still report "RLS enabled, no policy" as informational; do not add permissive policies just to silence that finding.
- Re-run Supabase Security Advisor after future schema changes. Keep database backups/PITR enabled if the current Supabase plan supports it, and periodically export a backup to a separate trusted location.

## Repository protections now present

- `public/_headers` adds baseline browser security headers and a restrictive Content Security Policy.
- Public read APIs use short `max-age=5, s-maxage=15, stale-while-revalidate=30` caching to reduce repeated origin/database work while keeping data reasonably fresh.
- The admin login/session implementation was not changed as requested.

## Important limitations

No configuration makes a public website completely attack-proof. Cloudflare WAF, Bot Fight Mode, and rate-limit rules must be enabled and verified in the dashboard; committing this file does not activate them. After deployment, verify the response headers and test normal clan search, clan details, player rankings, season history, and clan request flows.
