# Contributing to Democracy Unlocked

Thanks for being interested. This project exists because we think civic
infrastructure should be auditable and improvable by the community it serves.

Here's how to plug in.

---

## Ways to contribute

You don't have to write code to help.

- **🐛 File a bug.** Found something broken or confusing? [Open an issue](https://github.com/coworld-maker/we-the-people/issues/new?template=bug_report.md) with steps to reproduce.
- **✨ Suggest a feature.** Got an idea? [Open an issue](https://github.com/coworld-maker/we-the-people/issues/new?template=feature_request.md) describing the user problem.
- **📝 Improve the docs.** Typos, unclear instructions, missing context — please send PRs against [`docs/`](./docs).
- **🔬 Domain expertise.** The deterministic per-state impact weights in [`lib/data/state-impact-weights.ts`](./lib/data/state-impact-weights.ts) are heuristics drawn from public USDA / EIA / BLM / DHS / Census data. Subject-matter experts are extremely welcome to refine them with sources.
- **🌎 Translation.** Spanish UI is on the wishlist. If you'd like to lead that, open an issue and we'll scope it together.
- **💻 Code.** Read on.

---

## Local development setup

```bash
# Clone
git clone https://github.com/coworld-maker/we-the-people
cd we-the-people

# Install, and create .env.local (needs Node 24)
bash setup.sh

# Fill in the blanks in .env.local, then run setup.sh again.
# Minimum to run locally: a Supabase DB, a Clerk app, a Congress.gov key.
# AI features need ANTHROPIC_API_KEY but most of the app works without it.

# Run
npm run dev
```

For the local database, we recommend creating a free Supabase project of your own
and setting `DATABASE_URL` in `.env.local` to its connection string. `setup.sh` then
writes the SQL for the whole schema to a file and prints where it is. To do that
step by hand (it connects to no database):

```bash
D=$(mktemp -d)
echo 'export default { datasource: { url: "postgresql://x:x@127.0.0.1:1/x" } }' > "$D/prisma.config.mjs"
npx prisma migrate diff --config "$D/prisma.config.mjs" --from-empty --to-schema prisma/schema.prisma --script > "$D/schema.sql"
echo "$D/schema.sql"
```

Paste that file into your project's SQL Editor and run it once, while the database
is empty. Use made-up data only: the SQL doesn't turn on row level security, so
Supabase's public API may expose these tables. `prisma migrate deploy` and
`migrate dev` don't work in this repo; the runbook explains why.

See [`docs/RUNBOOK.md`](./docs/RUNBOOK.md) for everything else (syncs,
troubleshooting, ops).

---

## Picking something to work on

- Issues tagged **`good first issue`** are scoped to be approachable for a new contributor.
- Issues tagged **`help wanted`** are larger but well-defined.
- Anything else in the [issue tracker](https://github.com/coworld-maker/we-the-people/issues) is fair game — just comment first so we don't duplicate work.
- The [community feature poll](./docs/Community-Feature-Poll.docx) is a structured way to see what users have asked for.

If you want to propose something not in the tracker, **open an issue first**.
Don't write 600 lines of code as a surprise PR — we'd rather agree on the
direction before you invest time.

---

## Pull request workflow

1. **Fork** the repo (or branch directly if you have write access).
2. **Branch** from `main`: `git checkout -b your-feature-name`.
3. **Write** your change. Try to keep PRs focused — one logical change per PR.
4. **Test locally**: `npm run dev` + manual testing of the affected pages.
   `npm run build` should pass.
5. **Write a useful commit message.** Style: imperative mood, capitalize first
   word, explain the *why* in the body. Look at [recent commits](https://github.com/coworld-maker/we-the-people/commits/main) for examples.
6. **Open the PR.** Reference the related issue (`Fixes #123`).
7. **Update the DEVLOG.** Add a top-of-file entry to [`docs/DEVLOG.md`](./docs/DEVLOG.md)
   describing what you shipped. Format is documented at the top of that file.
8. **Wait for review.** We're a small team — give us a week. Bug us on the PR
   if we go quiet.

---

## Code style

- **TypeScript strict mode** — please don't add `any` without comment.
- **Functional React** — no class components.
- **Server components by default.** Use `'use client'` only when you need
  state, effects, or browser APIs.
- **Tailwind classes** for styling — no separate CSS files except `globals.css`.
- **CSS variables** for colors (`var(--accent)`, `text-[--text]`) so light/dark
  theme tweaks happen in one place.
- **No semicolons** in this codebase (matches Next.js conventions). The build
  doesn't enforce it but please match the surrounding style.
- **Comments explain why, not what.** The code shows what; you don't need to
  restate it. Comment when the choice is non-obvious or when there's a tradeoff
  the next reader should know about.

We don't run a formal linter / formatter (Prettier-style autofix) — but the
existing code is consistent. If you change tabs to spaces or alphabetize
imports in a PR, please do it in a separate commit so the substantive review
isn't drowned in noise.

---

## Database changes

Schema is in [`prisma/schema.prisma`](./prisma/schema.prisma).

For any new column or table:

1. Edit `schema.prisma`.
2. Generate the SQL and save it in `prisma/migrations/`, following "Making a
   schema change" in [`docs/RUNBOOK.md`](./docs/RUNBOOK.md#making-a-schema-change).
   Don't use `prisma migrate dev`.
3. Commit both the schema change and the migration file.
4. Say in the PR that it changes the database. **Deploys don't run migrations:** a
   maintainer applies the SQL to the live database by hand. New tables and columns
   go in before the PR is merged; removals wait until the code that used them is gone.

If you're touching encrypted fields or PII, please CC a maintainer on the PR.

---

## Tests

Tests are in [`__tests__/`](./__tests__) and use Vitest. Before opening a PR, run:

```bash
npm test
npx tsc --noEmit
```

They need no accounts, keys or database. GitHub runs `npm test` on every PR, but
not the type check.

- Add a test when you fix a bug or change how something is calculated.
- Tests that need a database use `startTestDb()` from `__tests__/helpers/test-db.ts`,
  which builds a throwaway one from `schema.prisma`. Never point a test at a real
  database.
- Don't run `npm run lint`: ESLint isn't set up, and it can rewrite `tsconfig.json`.

The tests don't cover how pages look, so please also describe your manual-testing
steps in the PR description.

---

## Code of Conduct

By contributing, you agree to abide by our [Code of Conduct](./CODE_OF_CONDUCT.md).
TL;DR: be kind, assume good faith, give people the benefit of the doubt.
This is a political-content platform — we're going to disagree, and that's
fine, as long as we do it respectfully.

---

## Communication

- **GitHub Issues** — bug reports, feature requests, design discussion
- **GitHub Discussions** (if enabled) — broader Q&A, ideas, show-and-tell
- **Email** — `hi@democracyunlocked.com` for anything that doesn't fit either
- **Security** — `security@democracyunlocked.com` (see [SECURITY.md](./SECURITY.md))

Welcome aboard. 🇺🇸
