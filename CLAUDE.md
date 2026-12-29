# Democracy Unlocked

Nonpartisan site for following Congress: bills, votes, lobbying and donors. This repo is public: never commit a
secret, a private note or anyone's personal details.

## Content
- No unverifiable facts. Show where a number comes from and link the official record.
- "We haven't checked" and "none" are different. Never show the first as the second.
- Lobbying: clients "lobbied on" a bill, never "for" or "against" it, because filings don't say. Never give an amount
  spent on one bill.
- Donors: say "people who work at" an employer, never that the company gave.
- Never reveal a person's vote. State totals stay hidden below `MIN_GROUP` voters (`lib/data/votePrivacy.ts`).
- Public pages must work signed out, and so must the APIs they call. Add those routes to `isPublicRoute` in
  `middleware.ts`.

## Code
- Search for an existing helper before writing one. Start with `lib/data/`, `lib/utils/`, `lib/bill-status.ts` and
  `lib/rate-limit.ts`.
- Comments explain why, or a trap the code can't show. Never use one to excuse a shortcut: fix it, or tell the owner.
  Update or delete a comment when the code it describes changes.
- Every call to an outside service needs a time limit (`__tests__/timeouts.test.ts` checks).
- Sync routes must call `checkSyncAuth` (`lib/auth/syncAuth.ts`).
- When a sync changes a bill, call `refreshBillPage`, and only if something changed. Each rebuild uses hosting quota.
- Never hard-code the current Congress. Use `congressForDate()`.
- Colors and type come from the tokens in `docs/design-system.md`. No new animations.

## Database
- Apply a migration to the live database before deploying code that needs it. Prisma reads every column, so a missing
  one breaks each page that uses that table. Deploys don't run migrations.
- Don't run `prisma migrate deploy` or `migrate dev` against the live database: it has no Prisma migration history.
- The build reads the database, so it must be awake.

## Checks
- Before committing: `npm test`, `npx tsc --noEmit` and `npm run build`. GitHub only runs the tests.
- Don't run `npm run lint`: ESLint isn't set up.
- Tests that need a database use `startTestDb()` (`__tests__/helpers/test-db.ts`), never the live one. Call it before
  importing anything that uses `@/lib/prisma`.

## Ask the owner first
Pushing (`main` deploys to the live site), changing the live database, sending email, publishing AI-written text, and
adding a dependency.

## More
`docs/passdowns/RESUME.md` has the current state, `docs/RUNBOOK.md` operations, `docs/ARCHITECTURE.md` structure.
