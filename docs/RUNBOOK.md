# Ops Runbook

Cheatsheet for day-to-day operations: deploys, migrations, syncs, troubleshooting.

> Pair with [`STATUS.md`](./STATUS.md) for env-var inventory and [`ARCHITECTURE.md`](./ARCHITECTURE.md) for system overview.

---

## Local development setup

```bash
git clone https://github.com/coworld-maker/we-the-people
cd we-the-people
bash setup.sh      # installs, creates .env.local; fill in its blanks and run it again
npm run dev        # http://localhost:3000
```

Don't copy the settings from Vercel: they point at the live database, and local testing would change real data. Use your own Supabase project and a Clerk development application. Every variable is listed in [`STATUS.md`](./STATUS.md#environment-variables).

The phone home-screen icons are drawn from `app/icon.svg`. After changing it:

```bash
node scripts/make-icons.mjs
```

---

## Deploys

**Auto-deploy on every push to `main`** via Vercel's GitHub integration. No manual step.

- Push to `main` → Vercel builds → if green, ships to production at https://www.democracyunlocked.com
- Preview deploys for branches: every branch gets a unique preview URL in the Vercel dashboard

**To roll back**: in the Vercel dashboard → Deployments → pick a previous successful deploy → "Promote to Production".

---

## Database migrations

⚠️ **Read this section in full before running anything against prod.**

### How it works here

- **Changes are applied by hand in Supabase.** Deploys don't run them: `postinstall` only runs `prisma generate`.
- **The record of what was applied is Supabase's migration history**, not Prisma's. Prod has no `_prisma_migrations` table.
- **`prisma/migrations/` is incomplete.** Many older changes were made only in Supabase, so the folder can't rebuild prod and doesn't show what has been applied.
- **Don't use `prisma migrate deploy`, `migrate dev` or `migrate resolve`.** They depend on Prisma's own history. There is no Prisma config file, so they stop with "datasource.url property is required". Don't add a config to get past that: `migrate deploy` could then try to repeat old changes on prod.

### Making a schema change

1. Edit `prisma/schema.prisma`, but don't commit yet.
2. Generate the SQL. This compares the last commit with your edit and connects to no database:

   ```bash
   D=$(mktemp -d)
   git show HEAD:prisma/schema.prisma > "$D/before.prisma"
   echo 'export default { datasource: { url: "postgresql://x:x@127.0.0.1:1/x" } }' > "$D/prisma.config.mjs"
   npx prisma migrate diff --config "$D/prisma.config.mjs" --from-schema "$D/before.prisma" --to-schema prisma/schema.prisma --script
   ```

   The placeholder config is required. Without it the command prints nothing and still reports success.
3. Save the SQL as `prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql` and read every line. Prefer `IF NOT EXISTS`, so a second run is harmless. For a new table add `ALTER TABLE "Name" ENABLE ROW LEVEL SECURITY;`, because Prisma leaves it out and Supabase could otherwise expose the table through its public API.
4. Run `npx prisma generate`, then `npm test`, `npx tsc --noEmit` and `npm run build`. The tests build their database from `schema.prisma`, so they don't test the SQL file itself.
5. With the owner's OK, apply the SQL to prod using the Supabase MCP's `apply_migration`, which records it in the history. The SQL Editor also works but doesn't record it. Then check that the new columns are there.
6. Only then push the code. Prisma reads every column, so code that deploys first breaks each page that uses the table.

**Removing or renaming a column is the other way round:** deploy code that no longer uses it, then remove it from prod.

---

## Data syncs (Congress.gov → DB)

These endpoints are auth-gated via the `CRON_SECRET` env var (must match `x-sync-secret` request header).

### Sync new bills

```bash
curl -X POST https://www.democracyunlocked.com/api/sync-bills \
  -H "x-sync-secret: $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"congress": 119, "limit": 250, "offset": 0}'
```

Repeat with `offset=250, 500, …` until the response stops returning new bills.

### Backfill missing policy areas (free, no AI)

```bash
curl -X POST https://www.democracyunlocked.com/api/bills/refresh-policy-areas?limit=50 \
  -H "Cookie: <signed-in user session>"   # auth required, but it's a user-facing endpoint
```

Or trigger via the UI banner on `/policy-areas` (the "Refresh from Congress.gov" button).

### Sync congressional roll-call votes

```bash
curl -X POST https://www.democracyunlocked.com/api/sync-congress-votes \
  -H "x-sync-secret: $CRON_SECRET"
```

### Sync representative metadata

```bash
curl -X POST https://www.democracyunlocked.com/api/sync-representatives \
  -H "x-sync-secret: $CRON_SECRET"
```

### Scheduling

GitHub Actions runs everything (`.github/workflows/`), sending `CRON_SECRET` with each request. Don't add Vercel crons: the routes ignore Vercel's cron header, which anyone can fake, and never put the secret in a URL, where it ends up in logs.

### Daily alerts

The "Daily alerts" workflow calls `POST /api/cron/alerts` at 16:00 UTC, after the nightly sync. It writes to the bell only and sends no email. Running it twice is safe. It covers votes from the last 3 days and bill moves from the last 7, so a longer gap in the sync is skipped, not sent late.

To see what a run would send, without writing anything (don't paste the output anywhere public, since it shows which bills people follow):

```bash
curl -X POST "https://www.democracyunlocked.com/api/cron/alerts?dry=1" -H "x-sync-secret: $CRON_SECRET"
```

### Nightly housekeeping

The "Housekeeping" job calls `POST /api/cron/maintenance`. It permanently deletes audit logs over 12 months old, digest sign-ups not confirmed within 30 days, expired usage counters and old IP hashes, and moves stored data to the current encryption key. The reply counts what it did; `failed` or `conflicts` above zero needs a look at the Vercel log.

### Changing ENCRYPTION_KEY

Never just replace it: everything stored would become unreadable.

1. In Vercel, add `ENCRYPTION_KEY_PREVIOUS` with the current key.
2. Set `ENCRYPTION_KEY` to a new one (`openssl rand -hex 32`) and redeploy. Both keys now work.
3. Let the Housekeeping job run (or start it) until its reply says `"safeToRemovePreviousKey": true`. That takes at least two runs.
4. Remove `ENCRYPTION_KEY_PREVIOUS` and redeploy. Database backups from before the change still need the old key.

### The build reads the database

Some pages are generated during the build, so a deploy fails while the Supabase project is paused. Restore the database first, then deploy.

---

## Monitoring & logs

### Application logs
- **Vercel Functions tab** — runtime logs from server components, API routes, edge functions
- **Vercel MCP** (if connected): `get_runtime_logs` lets you filter by level, status code, source
- Recent errors: `since: "30m"`, `level: ["error", "fatal"]`

### Build logs
- Vercel **Deployments** tab → click any deploy → "Build Logs"
- Useful for catching: type errors, missing migrations, env var issues

### Database
- Supabase **Database** → **Logs** — slow queries, errors, connection counts
- Supabase **Editor** for ad-hoc SQL

### AI usage
- Anthropic console: https://console.anthropic.com → Usage
- Watch for spikes: each bill analysis is ~$0.002 in Haiku tokens; if a day shows >$5, something's hot-looping

---

## Common tasks

### Reset a user's state preference

```sql
UPDATE "User" SET state = NULL WHERE clerkId = 'user_xxxxx';
```

### Force re-analysis of a bill (bypasses staleness check)

```sql
UPDATE "Bill" SET "aiAnalyzedAt" = NULL, "aiSummary" = NULL WHERE id = 'cuid_xxxxx';
DELETE FROM "ProCon" WHERE "billId" = 'cuid_xxxxx';
DELETE FROM "Impact" WHERE "billId" = 'cuid_xxxxx';
```

Then visit the bill page; auto-trigger fires fresh AI analysis on next view.

### Verify the pinned Claude model is still live

```bash
npm run check:model
```

Exits 0 = live, 1 = deprecation scheduled, 2 = retired, 3 = misconfigured. Run periodically; Anthropic gives ~6 months' notice on model retirements.

### Check what's in `Bill.stateImpacts` for a bill

```sql
SELECT id, "shortTitle", "policyArea", "stateImpacts"
FROM "Bill"
WHERE id = 'cuid_xxxxx';
```

If null: AI hasn't analyzed it yet (and there's no deterministic mapping for the policy area). Force generation by visiting the bill page or calling `POST /api/bills/[id]/state-impact`.

---

## Troubleshooting

### "Module not found" errors after `git pull`

```bash
rm -rf node_modules .next
npm install
npm run dev
```

### Prisma client out of date

```bash
prisma generate
```

This runs automatically on `npm install` via `postinstall`. Run manually if you change `schema.prisma` mid-session.

### Build fails with "Type X not assignable to Y"

Most commonly: schema drift between `prisma/schema.prisma` and the actual DB. Compare the table's columns in Supabase with `schema.prisma`. Mismatch usually means a migration was applied to one side but not the other.

### Claude API returns 404 not_found_error

The pinned model in `lib/services/aiService.ts` (constant `CLAUDE_MODEL`) has been retired. Run `npm run check:model` and replace with the latest model from https://platform.claude.com/docs/en/about-claude/models/overview.

### Cookie banner re-appears every visit

User has cookies blocked in their browser, OR `localStorage` is unavailable. Check the browser's site settings; this is expected behavior for the privacy-strict configuration.

### `/states/[code]` delegation sidebar is empty

`Representative.state` is stored as the full name ("California") but you're filtering by 2-letter code. Always use `abbrToName(code)` from `lib/utils/state-codes.ts`.

---

## Security incidents

If you suspect a breach (unauthorized DB access, leaked credentials, unusual log activity):

1. **Rotate credentials immediately**:
   - Supabase service role key (Settings → API)
   - Clerk secret key (Settings → API keys → revoke + create new)
   - Anthropic API key (Console → API keys)
   - `CRON_SECRET` (Vercel env vars)
2. **Assess scope** — what data was potentially exposed, when, by whom
3. **Notify within 72 hours** (GDPR) if EU/UK user data is potentially affected:
   - The relevant Data Protection Authority
   - Affected users (if high risk)
4. **Document everything** — timeline, scope, actions taken
5. **Post-mortem** — root cause, prevention measures, update this runbook

Mailbox for handling: `privacy@democracyunlocked.com` (set up before launch).

---

## Useful commands cheat-sheet

```bash
# Local dev
npm run dev                          # start dev server
npm run build                        # production build (replicates Vercel)
npm test                             # all tests
npx tsc --noEmit                     # type check (ESLint isn't set up)
npm run check:model                  # verify Claude model still live

# Prisma
npx prisma generate                  # regenerate client after schema change
# Schema changes: see "Database migrations" above. Don't use migrate dev, migrate deploy or db pull.
# To browse rows use the Supabase Table Editor: prisma studio needs a config file we don't have.

# Asset prep
node scripts/make-icons.mjs          # redraw the phone icons after changing app/icon.svg

# Git
git log --oneline -- path/to/file    # history of a single file
git log --all --grep="<pattern>"     # search commit messages

# Vercel (via CLI if installed)
vercel logs --prod                   # tail production logs
vercel env ls                        # list configured env vars
```
