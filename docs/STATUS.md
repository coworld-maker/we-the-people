# Current Status

Snapshot of where the project is. Update it when something meaningful changes: a deploy, a new env var, a data refresh, blocked work resolved.

> Last updated: **2026-12-29**. For the detailed, session-by-session state read [`passdowns/RESUME.md`](./passdowns/RESUME.md).

---

## Production

- **URL**: https://www.democracyunlocked.com
- **⚠️ Offline since about 2026-12-14**: the hosting plan's monthly limit was reached. Expected back around 2027-01-13. Pushes to `main` can't deploy until then, so `main` is ahead of what was last live. Restart steps are at the top of [`RESUME.md`](./passdowns/RESUME.md).
- **Branch**: `main` (normally deploys to production via Vercel on every push)
- **Repo**: https://github.com/coworld-maker/we-the-people

## Tech stack

| Layer | Stack |
|---|---|
| Framework | Next.js 15 (App Router) + React 19 + TypeScript, Node 24 |
| Styling | Tailwind 3 + CSS variables ([`design-system.md`](./design-system.md)) |
| Auth | Clerk |
| DB | Supabase Postgres + Prisma 7 |
| AI | Anthropic Claude; the model is `CLAUDE_MODEL` in `lib/services/aiService.ts` |
| Maps | `d3-geo` + `topojson-client` + `us-atlas` (CDN) |
| Hosting | Vercel |
| Email | Resend (`lib/email.ts`) |
| Scheduled jobs | GitHub Actions (`.github/workflows/`), not Vercel Cron |
| Tests | Vitest, run by GitHub on every PR and push to `main` |

## Data state (counted 2026-12-29)

| Table | Count | Notes |
|---|---|---|
| `Bill` | 8,889 | 8,554 have a policy area. Newest added 2026-12-13 |
| `Representative` | 546 (538 with `currentTerm`) | `state` holds the full name ("California"), not the 2-letter code; convert via `lib/utils/state-codes.ts` |
| `CongressVote` | 297,687 | One row per member per roll call. Latest roll call 2026-12-11 |
| `BillNewsArticle` | 749 | |
| `LobbyingRegistration` | 0 | Created 2026-12-29; the names still have to be loaded |

**Syncs**: "Daily Data Sync" runs at 02:00 UTC and last succeeded on 2026-12-13. It calls the live site, so it fails while the site is offline. The weekly digest email runs on Mondays at 12:00 UTC.

## Environment variables

Set these in Vercel project settings, and in `.env.local` for local work (`bash setup.sh` creates that file).

| Variable | Purpose | Required? |
|---|---|---|
| `DATABASE_URL` | Supabase connection string | ✅ |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk auth, browser side | ✅ |
| `CLERK_SECRET_KEY` | Clerk auth, server side | ✅ |
| `CONGRESS_API_KEY` | Congress.gov API (free, register at api.data.gov) | ✅ |
| `ENCRYPTION_KEY` | Encrypts email, ZIP and vote reasoning; 64 hex characters. **Never just replace it**: see [`RUNBOOK.md`](./RUNBOOK.md#changing-encryption_key) | ✅ |
| `CRON_SECRET` | Authorizes the sync endpoints. Must match the GitHub Actions secret | ✅ |
| `ANTHROPIC_API_KEY` | AI features | For AI |
| `RESEND_API_KEY` | Sending email | For email |
| `RESEND_WEBHOOK_SECRET`, `INBOUND_FORWARD_TO` | Forwarding mail sent to our addresses | For inbound email |
| `ADMIN_USER_IDS` | Clerk IDs of admins, comma-separated | For moderation |
| `ENCRYPTION_KEY_PREVIOUS` | The old key, only while changing `ENCRYPTION_KEY` | ⬜ Optional |
| `OPEN_FEC_API_KEY` | Donor figures and Senate races; without it a shared demo key with low limits is used | ⬜ Optional |
| `LDA_API_KEY` | Lobbying filings; works without it | ⬜ Optional |
| `NEWSDATA_API_KEY` | Backup news source | ⬜ Optional |
| `GOOGLE_CIVIC_API_KEY` | Upcoming elections list | ⬜ Optional |
| `OPENSTATES_API_KEY` | State legislatures | ⬜ Optional |
| `NEXT_PUBLIC_APP_URL` | Site address used in email links; defaults to production | ⬜ Optional |
| `NEXT_PUBLIC_FEEDBACK_URL` | Community poll link | ⬜ Optional |

## Open items

1. **Restart after the outage**, in the order given in [`RESUME.md`](./passdowns/RESUME.md).
2. **Privacy policy blanks** in `app/(legal)/privacy/page.tsx`: postal address and EU/UK representative.

From the May list, not re-checked since: counsel's review of the privacy policy (votes are political opinions under GDPR Art. 9), and data-processing agreements with Clerk, Supabase, Vercel, Anthropic and Resend.

## In progress

- **"Who's behind this bill?"** (lobbying clients and donor employers on bill pages): the code is on `main` and the table exists. Left to do: load the names, then deploy.

## Known issues / debt

- **`Representative.state` uses full state names** while most of the app uses 2-letter codes. Helpers in `lib/utils/state-codes.ts` bridge this. Long-term: add a 2-letter column.
- **`prisma/migrations/` is incomplete.** Changes are applied through Supabase, which keeps the record; prod has no Prisma migration history. Don't use `prisma migrate deploy`, `migrate dev` or `migrate resolve`. See [`RUNBOOK.md`](./RUNBOOK.md#database-migrations).
- **Governor ratings on `/elections` are entered by hand** and nothing refreshes them.

## Useful links

- Vercel project: https://vercel.com/htn-holdings/democracyunlocked
- Supabase project: `https://supabase.com/dashboard/project/<project-id>` (team members get the real link via 1Password / shared notes — not pasted here so this doc stays public-safe)
- Anthropic console: https://console.anthropic.com
- Clerk dashboard: https://dashboard.clerk.com
- Congress.gov API docs: https://api.congress.gov
