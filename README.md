# Clash of Donations (COD) — Free-First Starter

Theme: Midnight Black + Electric Blue.

## Current state
This is the initial frontend and infrastructure scaffold. It intentionally shows no fabricated rankings. Live clan data remains unavailable until the official Clash of Clans API token, Supabase project and approved clan records are configured.

## Architecture
- Cloudflare Pages: static frontend (`public/`) and Pages Function (`functions/`)
- Cloudflare Worker: server-side API integration (`workers/api-worker.js`)
- Supabase: approved clan registry and historical snapshots (`supabase/schema.sql`)
- GitHub: source control and backups

## Deploy frontend to Cloudflare Pages
1. Push this repository to GitHub.
2. In Cloudflare Pages, import the GitHub repository.
3. Set build command to blank and output directory to `public`.
4. Add `COD_API_BASE` as a Pages environment variable after the API Worker is deployed.

## Security
- Never commit Supercell API tokens, Supabase service-role keys, passwords or OTPs.
- Store secrets in Cloudflare Worker secrets, not in browser JavaScript or Git.
- Do not expose Supabase service-role credentials to the public site.

## Important refresh limitation
The UI can refresh its display on a short interval, but the official game API must not be polled every 10 seconds for every visitor. A backend collector should fetch only approved clans at a conservative, API-compliant cadence, cache the result, and let browsers read the cached snapshot. Cloudflare Cron Triggers are minute-granularity, not 10-second schedules.

## Data policy
- No pre-launch historical data is invented.
- A clan starts accumulating COD history only after approval and tracking start.
- Season history is generated from snapshots collected by COD after tracking begins and retained for 90 days (three months).


## Telegram webhook deployment
Cloudflare Pages environment secret changes take effect after a new deployment. The Telegram webhook setup endpoint is `/api/telegram-setup`.


## Telegram admin bot (current implementation)
Pages Functions:
- `POST /api/telegram`: Telegram webhook with secret-header validation.
- `/api/telegram-setup`: one-time webhook registration page.
- `POST /api/clan-requests`: stores clan join requests and notifies the admin.
- Bot commands: `/start`, `/id`, `/help`, `/admin`, `/pending`.
- Pending requests can be approved/rejected from Telegram inline buttons. Approval records the request decision; it does not fabricate clan metadata or historical donation data.

Required Cloudflare Pages secrets:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `COD_ADMIN_CHAT_ID`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Apply `supabase/schema.sql` in the Supabase SQL Editor before enabling request handling. Never commit or share the service-role key. After adding or changing Pages secrets, trigger a new deployment.
