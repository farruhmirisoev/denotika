# Denotica — Telegram Mini App for sports coaches

A coaching/billing platform delivered as a Telegram Mini App (React + Vite + TS + Tailwind)
on a Supabase backend (Postgres, Deno Edge Functions, Cron, Queues via pgmq, private Realtime).

First release scope: coach onboarding; Free/Pro informational overview with immediate free
continuation; dashboard + debtors; students, guardians, basic groups, membership plans and
subscriptions; transactional manual payment recording (cash / card-transfer) with partial
payments and reversals; parent/student invitations with read-only views; automated + manual
Telegram reminders with templates and history; tournament/exam event collections.

Deferred: schedules/attendance/QR, training/nutrition/chat, analytics/halls/revenue-share.

## Repository layout

- `apps/web` — Telegram Mini App frontend (React Router + TanStack Query + Tailwind v4).
- `packages/contracts` — shared Zod schemas, money helpers and API types (single source of truth).
- `supabase/migrations` — schema, RLS, ledger, reminders, realtime/cron SQL.
- `supabase/functions` — Deno Edge Functions: `api` (router), `telegram-webhook`, `reminder-worker`.
- `supabase/tests` — PGlite DB tests, worker unit tests, pgTAP queue tests.

## Local development

```bash
npm install
cp .env.example .env        # fill in real values; never commit .env
npm run dev                 # frontend on :5173
npm run check               # typecheck + unit tests + production build
npm run test:edge           # Deno edge-function tests
```

### Run the whole app in a browser (local Supabase)

Needs Docker (OrbStack or Docker Desktop) running and Supabase CLI 3.1 or newer (older CLIs
ignore `supabase/config.jsonc`). No Telegram, no hosted project. Local ports are 544xx
(54321 is often taken, e.g. by CleanMyMac):

```bash
npm run dev:local     # local Supabase + api + web; opens http://localhost:5173
npm run dev:reset     # back to the sample data in supabase/seed.sql
npm run dev:stop      # stop the containers
```

The page asks who to sign in as: the test coach (groups, students, payments,
lessons), the test parent (two linked children) or a new user (try sign-up).
A small "DEV" bar on top switches user and stands in for Telegram's back button.
`?dev_as=coach` skips the question; `?startapp=<token>` opens an invite link.

How sign-in works locally: the api runs with a made-up bot token, and the dev
page signs Telegram-style initData with that same token, so the api checks it
exactly as in production. The hosted api uses the real, secret token, so this
cannot sign anyone in there, and the dev page is left out of production builds.
Things only Telegram can do (sharing a phone number, bot messages to parents)
don't happen locally: messages fail and show in the reminder history.
Database UI (Studio): http://127.0.0.1:54423

Database tests run against in-memory PGlite (no Docker needed):

```bash
npm test
```

The `realtime_cron` migration (pgmq / pg_cron / pg_net / Realtime / Vault) is excluded from
PGlite and is exercised by `supabase/tests/database/queues.test.sql` (pgTAP) on a real stack:

```bash
supabase test db
```

Browser e2e (Playwright) runs the Mini App against the Vite dev server with the
Telegram SDK and the REST API mocked in-page (`e2e/mock.ts`), so it needs no
Supabase project or bot. It covers coach, parent, contact-verification and
onboarding journeys plus a 320 px no-overflow check on every screen:

```bash
npx playwright install chromium   # once
npm run test:e2e
PW_CHANNEL=chrome npm run test:e2e   # or reuse the installed Google Chrome
```

## Security model (summary)

- Raw `initData` is HMAC-validated on every request (key `WebAppData`, data = bot token);
  `initDataUnsafe` is never trusted. `auth_date` must be within 1h and not >30s in the future.
- The browser receives only an opaque app-session token, held in memory and sent as
  `x-app-session`; the server stores its hash bound to the Telegram identity + initData
  fingerprint. Sessions cannot outlive the accepted initData.
- Own-contact verification uses a private chat where `contact.user_id == message.from.id ==
  chat.id`; 6-digit app-generated codes (5-min expiry, attempt + rate limits). No SMS.
- Money is integer minor units (tiyin) end to end; JSON carries decimal strings, never floats.
- All ledger mutations are transactional with deterministic charge locking; overpayment is
  rejected and reversals retain history. Balances are always derived (charges − net allocations).

## Deployment

1. Create a Supabase project; run `supabase db push` (applies `supabase/migrations`).
2. Set every secret from `.env.example` in Supabase → Edge Functions → Secrets
   (`supabase secrets set ...`).
3. Deploy functions: `supabase functions deploy api telegram-webhook reminder-worker`.
4. Point the Telegram bot webhook at `.../functions/v1/telegram-webhook` with
   `TELEGRAM_WEBHOOK_SECRET` as the secret token.
5. Store `REMINDER_WORKER_SECRET` and the cron-driven worker URL via Vault (see the
   `realtime_cron` migration) so pg_cron can invoke the worker.
6. Build the frontend with `VITE_API_URL` and host the `apps/web/dist` output (e.g. Cloudflare
   Pages). Register the Mini App URL with BotFather.

## Release gates (NOT yet satisfied locally)

The following require real infrastructure and are explicit pre-production gates:

- Apply migrations and run `supabase test db` (pgTAP) against a real Supabase project to
  validate pgmq / pg_cron / pg_net / Realtime / Vault wiring.
- End-to-end Telegram staging: real bot webhook, own-contact OTP, reminder delivery and
  Realtime invalidation observed in an actual Mini App session.
- Browser e2e (`npm run test:e2e`) against a deployed staging frontend + API.

`npm run dev:local` now runs the database, Realtime, cron and the api locally, so most of
this can be tried there first; the Telegram parts still need a real bot and staging.
