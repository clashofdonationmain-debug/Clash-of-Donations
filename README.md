# Clash of Donations (COD)

Theme: Midnight Black + Electric Blue.

## Official website and founder

- Official website: https://clashofdonations.com/
- About the platform and founder: https://clashofdonations.com/about
- Founder & Creator: **Reetam Khan**
- Clash of Donations (COD) is an independent community leaderboard for Clash of Clans donation rankings and player statistics. It is not affiliated with or endorsed by Supercell.

The website's About page is the primary public reference for the platform's founder information. The project repository documents the software and its implementation; it is not an independent identity verification source.

## Current state
COD is live. Approved clans are collected through the official Clash of Clans API by server-side Cloudflare functions and stored as verified snapshots in Supabase. The public site reads those saved snapshots; it does not invent ranking values. Daily and hourly figures are shown only when a reliable baseline is available.

## Architecture
- Cloudflare Pages: static frontend (`public/`) and Pages Functions (`functions/`)
- Cloudflare Worker: scheduled server-side API collector (`workers/api-worker.js`)
- Supabase: approved clan registry, current roster, donation snapshots and season history
- GitHub: source control and backups

## Refresh and capacity
- The backend collector runs on a minute-based schedule and processes approved clans in small batches.
- Browser refreshes read the saved database snapshots; they do not call Supercell directly.
- COD currently supports up to 25 approved, active clans (enforced atomically by the database). Actual refresh time depends on the number of clans and API response times.

## Security
- Never commit Supercell API tokens, Supabase service-role keys, passwords or OTPs.
- Store secrets in Cloudflare Worker/Pages secrets, not in browser JavaScript or Git.
- Do not expose Supabase service-role credentials to the public site.

## Data policy
- No pre-launch historical data is invented.
- A clan starts accumulating COD history only after approval and tracking start.
- Completed COD season history is retained for 90 days (three months).
- Player snapshots are kept for short-term donation calculations; completed season summaries are stored separately.

## Telegram admin bot
Pages Functions:
- `POST /api/telegram`: Telegram webhook with secret-header validation.
- `/api/telegram-setup`: one-time webhook registration page.
- `POST /api/clan-requests`: stores clan join requests and notifies the admin.
- Bot commands: `/start`, `/id`, `/help`, `/admin`, `/pending`.

Required Cloudflare Pages secrets:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `COD_ADMIN_CHAT_ID`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Never commit or share the service-role key. After adding or changing Pages secrets, trigger a new deployment.
