# ▶ RESUME HERE — fast bootstrap for the next session

_Last updated: 2026-09-11 evening (see the top status block below). This is the "start here" file. Latest detail:
[2026-09-02-lobbying-dollar-attribution.md](./2026-09-02-lobbying-dollar-attribution.md)
(prior: [2026-08-24-data-correctness-sweep.md](./2026-08-24-data-correctness-sweep.md),
[2026-06-29-summaries-crons-links-launchprep.md](./2026-06-29-summaries-crons-links-launchprep.md))
(prior: [2026-06-27-roster-audit-codereview.md](./2026-06-27-roster-audit-codereview.md),
[2026-06-19-mobile-rep-data-fixes.md](./2026-06-19-mobile-rep-data-fixes.md))._

## ⛳ Restart order after the Dec 2026 outage (written 2026-12-27)
Nightly syncs last succeeded on 2026-12-13. `congressForDate()` moves the site to the 120th Congress on
Jan 3, 2027 (00:00 UTC) even while it is offline, but the roster, bills and votes only change when the
syncs run. Until then a ZIP in a redrawn state (AL CA FL LA NC OH TN TX UT) can match a new district
number to the old member, and lists limited to the sitting Congress are empty.

0. **Database changes: done 2026-12-29.** `20261229000000_lobbying_registrations`, `20261230000000_alerts` and
   `20261230010000_email_choice` are on the live database, and its columns match `prisma/schema.prisma`.
   The last one turned the weekly email off for every account until that person says yes on their dashboard,
   so the first digest after the restart goes only to them and to confirmed ZIP-only subscribers.
   **Still to do: load the lobbying names** with `scripts/import-lobbying.mjs` (dry run, then `--write`),
   before the deploy, because loading does not refresh pages that are already cached. Until the names are
   loaded the home page falls back to "See what Congress is doing."
   **And load the bills and votes missed during the outage**, also before the deploy and with the owner's OK.
   Collect them again first, a day or two before the restart, so they are current:
   `node scripts/collect-backfill.mjs <dir> 2026-12-12`, then `scripts/import-backfill.mjs <dir>` (dry run, then
   `--write`). It needs no Vercel or Congress.gov quota, fills the roll calls the syncs skipped since January
   2025, and gives Senators Lindsey and Darline Graham back their own votes. Senate roll calls with a senator
   our roster lacks (Sherrod Brown, from roll 315) are skipped; step 2 or a second import adds them.
   **Set the privacy policy dates** (`EFFECTIVE` and `LAST_UPDATED` in `app/(legal)/privacy/page.tsx`) to the
   day it goes live: its text already covers the alerts and the weekly email.
1. Check that the database is awake (`next build` reads it), then deploy and confirm the site loads.
2. Run **Daily Data Sync** by hand with `days` = days since the backfill was collected plus 2 (without a
   backfill, since Dec 13; max 60, so by Feb 9) and `only_bills` off. The Senate vote jobs wait for the representatives job, because senators are matched
   by name from our roster: one who isn't in it yet is silently left out, and the roll call then counts
   as done for good. Everything else starts together; the vote sync imports a bill it can't find (up to
   25 per request). The wait only works once this workflow version is on `main`.
3. In the representatives job, check `synced` is about 535 and `retireSkipped` is false. If the roster was
   still missing new senators, Senate votes from that run need a repair, not just a rerun.
4. Fill in missed roll calls, if any are left after the backfill (a dry run says how many it skipped). A normal
   run takes at most 10 per chamber and session.
   - Senate: later runs pick up the rest.
   - House: later runs skip anything below the highest roll number stored, so a long gap can leave
     permanent holes. Compare stored roll numbers with the official list and rerun with `house_rolls`
     (max 60).
   After Jan 3, `rolls_session` 2 = 119th/2026 and 1 = **120th/2027** (the form still says 2025).
5. Spot-check ZIPs that change district: 84018 (UT-1 → UT-3), 75032 (TX-4 → TX-32), 36040 (AL-7 → AL-2).
   The member shown must be the new one. Also check /bills "Not yet passed" and /scorecards.
6. Finish before Monday 12:00 UTC, when the weekly digest sends itself, or that email uses partial data.
7. Last, and only with the owner's OK: "Meet your new delegation email", dry run first. It refuses to
   send until the roster has new members.

## 30-second context
Democracy Unlocked™ — civic app, Next.js 15 on Vercel, public repo (AGPL), Supabase/Prisma, Clerk auth.
**Local `node_modules` IS installed as of 2026-09-02** — `./node_modules/.bin/tsc --noEmit` and `npm test` both run locally, no push needed. (Older passdowns say "no local Node"; that's stale.)
But there are **no `.env` files**, so the app itself still cannot boot locally — anything needing Prisma or Clerk must be verified on a Vercel preview.
GitHub Actions `test.yml` = unit tests.
Strategic moat: **community + accountability** (citizen voting, discussions, money-in-politics), not AI summaries.

## Recently fixed (2026-06-27)
Congressional roster audit (all 50 states vs 2020 apportionment) → 4 stale members retired (Apr-2026 deaths/resignations) · **`sync-representatives` now auto-retires departed members** (`notIn(seen)` + `MIN_EXPECTED_MEMBERS=400` guard — was append-only) · high-effort code review fixed 10 bugs incl. **a `CRON_SECRET`-unset auth bypass on every sync route** (now centralized in `lib/auth/syncAuth.ts`), LDA firm over-count, FEC `Math.max(...[])`→`-Infinity`, dashboard "mismatches this week" accuracy, `VotingPanel` double-count on re-vote. All merged via **PR #13 → `e5e8682`**.
**Superseded:** the old `landing-broadsheet` branch is gone; the landing page was redesigned in Sep 2026 (see the status blocks below).
**Known silent-empty risks (not fixed):** `/elections` (static fallback now exists, but live data still needs retired Google Civic API), lobbying firm-count badge (sync-lobbying unscheduled), `OPEN_FEC_API_KEY` unset in Vercel. See latest passdown §3.

## ⛳ Status (2026-09-12)
- **/elections Senate races from the FEC** (`dc05fe0`): `getSenateRaces()` in `lib/api/fec.ts`
  (all 35 races incl. the OH/FL specials, cached 24h) + tested `lib/data/senateRaces.ts`. Replaced a
  hand-typed list with four wrong seats (GA "Ossoff not running", MT Tester, NC Budd, OH Moreno).
  Labeled "filed with the FEC, by money raised — not a ballot": FEC data keeps primary losers and
  withdrawals and doesn't mark results. Senate ratings dropped (no source). The FEC's own
  `incumbent_challenge_full` handles retirements ("Open seat") and specials correctly.
- **Dashboard feed privacy** (`85067c2`): "Platform activity" used to show every user the last 15
  votes with each voter's real first name and position ("Waver voted yes on HR 9055"), breaking the
  About page's "votes are anonymous / never share individual voting records". Founder's choice: your
  own activity ("You voted yes on …") + everyone else only as anonymous per-bill totals ("4 people
  have voted on HR 9055", counted with `groupBy`, no names or positions loaded) + rep-mismatch
  items. `lib/data/activityFeed.ts` (tested). **Never show another user's name or position.**
- **House card** (`a479bde`): counts current voting members from the roster (Congress.gov, synced
  nightly), excluding the six non-voting delegates — 218 R / 214 D / 1 I / 2 vacant on Sep 12 —
  instead of the hand-typed "220 R / 215 D (est.)".
- **Signed-in walkthrough (Sep 12):** dashboard rep cards show "No shared votes yet" and the
  delegation card "Not enough overlap yet" (correct: none of the owner's 8 votes overlap a passage
  roll call); Ossoff's scorecard renders (46 votes, 98% attendance, 89% party line).
- **Governor ratings checked** (`b446033`): incumbents/term limits were all right, but 5 of 8
  ratings didn't match Cook (TX, NY, PA, GA, AZ) and three Cook toss-ups were missing (NV, OH, WI).
  Now 11 rows in Cook's wording, labeled "checked Sep 12, 2026" via the `GOV_RATINGS_CHECKED`
  constant in `app/(dashboard)/elections/page.tsx`. Still hand-entered — nothing refreshes them, so
  re-check against Cook (or Wikipedia's predictions table) and bump the date when you do.
- **Google Civic is fine for what we use:** only the `representatives` endpoint was retired; the
  `elections` list still works and `GOOGLE_CIVIC_API_KEY` is set on prod (it showed the DE primary).
- **Testing tip:** OpenFEC's `DEMO_KEY` allows 40 calls/hour; prod uses `OPEN_FEC_API_KEY` (1,000/hr).
- **Signed-in checks:** the owner's Chrome (claude-in-chrome MCP) is signed in to prod — use it to
  verify signed-in pages instead of calling them unverifiable.

## ⛳ Status (2026-09-11, evening)
**✅ Merged to `main` and verified on production** (except where marked). 76 unit tests.
- **Key hero:** mobile-first order, redrawn key, scroll-to-results on phones only (`a17b11e`). The
  key's bow already matches the solid dome — ignore that "Next candidate" in the block below.
- **About page** (`app/(dashboard)/about/page.tsx`, the only /about route): restyled to the redesign
  (flat navy, serif, ruled lists) with a "Meet the founder" section (`public/founder.jpg`, name
  Coleman Dumas IV). The bio was drafted by Claude and published at the founder's request ("publish
  for now") — he may edit it. **"Nonpartisan" is a staple — keep it** (hero eyebrow, landing CTA,
  About). Still-unverified About claims: "Free forever", AI "impact assessment across demographics".
- **Nav:** About tab in the desktop NavBar, an About link in the landing header, and a **5th mobile
  tab** — supersedes the June "mobile tab bar stays at 4 tabs" decision.
- **Public signed out:** `/privacy`, `/terms`, `/about`, the `/bills` list, and every bill-page
  section. `middleware.ts` also lists the read APIs `/api/bills/(.*)/state-impact`,
  `/state-sentiment` and `/discussions`. The matcher is path-based, not method-based: **every write
  handler on those routes keeps its own auth check** (verified 401 signed out) — never remove them.
- **Privacy:** discussion authors leave the server only as `{ id, username, displayName }`
  (`lib/data/discussionAuthor.ts`, tested). Full last names used to reach every signed-in browser.
- **Signed-out UX:** notification bell only for signed-in users (`<SignedIn>`); search shows "Sign
  in to search" (search stays signed-in only — founder's choice); BillImpactMap never
  auto-generates AI analysis for signed-out visitors; DiscussionBoard shows a sign-in prompt and
  hides Reply/Report. These components also treat a 401/404 as signed out, because **Clerk never
  loads on preview domains** (`window.Clerk.loaded` stays false) — `useAuth()`-gated UI can't be
  checked on previews, only on production.
- **Alignment** (`e143549`): `AlignmentService.calculateAlignment` reads stored `CongressVote`
  (`ON_THE_BILL`, latest per bill) instead of live Congress.gov calls, and `alignmentPct` is null —
  never 0 — with no overlap ("No shared votes yet" on the rep card). Both alignment calcs share
  `tallyAgreement` (`lib/data/agreement.ts`, tested). On 2026-09-11 only 6 users had yes/no votes
  and none overlapped their delegation's passage votes, so every score is "no shared votes yet".
  **Not verified signed in.**
- **Tab titles:** pages set a bare `title`; the root layout's template adds "| Democracy Unlocked"
  (it was doubled on 13 pages). Don't hard-code the site name in a page title again.
- **Repo cleanup:** 22 merged remote branches and 5 stale `.claude/worktrees/agent-*` worktrees
  (only untracked `node_modules` in each) deleted; local branches pruned to `main`. Remote now has
  only `main` plus the unmerged `claude/fix-vercel-deployment-Ld6an` (not ours — left alone).
- **Preview gotcha:** create `get_access_to_vercel_url` links for a deployment's own URL *after* it
  is READY. Links made mid-build, or for the branch alias, bounce to the Vercel login page.
- **Open:** owner should eyeball signed-in pages (dashboard alignment, scorecards); AI summary
  backlog ~2,160 bills, clearing ~600/night (nightly job green all week); `/elections` governor
  ratings are still hand-typed (Senate races now come from FEC filings — see the 2026-09-12 block); Terms trademark clause undrafted; digest needs a verified Resend
  domain; unmerged remote branch `claude/fix-vercel-deployment-Ld6an` was left alone (not ours).

## ⛳ Status (2026-09-11)
**✅ Merged to `main` and verified on production** (except where marked).
- **Roll calls, not bills** (`961905f`). `CongressVote` is now one row per member per ROLL CALL:
  unique `(bioguideId, chamber, congress, session, rollNumber)`, plus `question` ("On Passage",
  "On Cloture on the Motion to Proceed", …) and `kind` ('passage' | 'procedural'). The old
  `(bioguideId, billId)` unique index is DROPPED (Supabase migrations
  `congress_vote_per_roll_call_step1/2`). Why: 37 of 44 stored Senate and 31 of 124 House roll
  calls were procedural but shown/scored as a Yea/Nay on the bill, and later roll calls
  overwrote earlier ones member by member. `lib/data/voteKinds.ts` is the single source:
  `classifyVote` (House "rules" = procedural), `agrees()`, `ON_THE_BILL`, `latestPerMemberBill`.
  **Every "how did they vote on this bill" / alignment reader must filter `ON_THE_BILL`.**
- **Casing bugs fixed in the same change** — stored positions are lowercase ('yea', 'not_voting');
  user votes are 'yes'/'no'/'abstain'. Were silently never matching: dashboard delegation
  alignment (always "not enough overlap"), scorecard alignment (every overlap a disagreement →
  false 0%), bill-page "Agrees with you", rep-mismatch feed (and its text always said "voted NO"),
  My Representatives recent votes. Scorecard "party line" counted the whole chamber; now same
  party, per roll call. **Not verified in a signed-in browser** — Clerk won't run on previews and
  we can't sign in to prod. Owner should eyeball dashboard + a scorecard.
- **Sync** captures the question (Clerk XML / senate.gov menu), writes one multi-row upsert per
  roll call (`a829f81`; was ~435 round-trips each), and takes `rolls: [..]` to (re)process
  explicit roll numbers, skipping ones already complete.
- **Restore — DONE.** The old high-water-mark skip meant most roll calls were never stored. A
  scan of the official records found 559 roll calls on bills we hold missing/incomplete; a
  one-off workflow refilled them (since deleted, `a909143`). Now: **House 432 roll calls /
  186,467 member votes (254 on the bill itself); Senate 204 / 20,037 (48 on the bill itself)**,
  up from 124 and 44. Every row has `question` and `kind`; no partial roll calls.
- **Senate questions were never captured** by the sync: senate.gov's vote menu wraps
  `<question>` onto a new line and the parser used a `.`-regex. Fixed (`a909143`, reads the
  per-vote XML) and the 162 affected roll calls backfilled from the official records.
- **Amendment-vote gap — CLOSED** (`b69ae3d`). Congress.gov's House vote list names the
  amendment, not the bill, for amendment roll calls, so the sync skipped 87 of them. The sync
  now falls back to the House Clerk's `<legis-num>` (`parseLegisNum` in voteKinds.ts). All 87
  restored; **House now 280/280 (2025) and 239/239 (2026) roll calls on bills we hold — an
  exact match with the official records**; Senate 136 and 68. 0 rows without question/kind.
- **Landing:** headline "See what Congress is doing.", button "Find my reps"; ambiguous ZIPs
  offer "Not sure which? Use your street address" → `POST /api/landing/district-by-address`
  (US Census geocoder; address never logged/stored) + house.gov fallback link. Tested:
  30165 + "1600 Martha Berry Hwy NW" → GA-14 auto-picked, focus + status correct.
- **Signed-out visitors** to protected pages now get `/sign-in?redirect_url=…` (307) instead of
  a 404 (`b1dd82c`, `middleware.ts`). APIs unchanged.
- **AI summary backlog:** nightly pre-warm raised to ~600/night (`45e96f2`); 2,198 bills were
  unsummarised → ~4 nights, ~$22 of Anthropic credit at ~$0.01/bill.
- **Next candidates:** (the landing key, `KeyLock.tsx`, was removed 2026-12-29) "Recent votes" panel on rep cards (option A from the council, now unblocked by
  `kind`); `alignmentService.calculateAlignment` still returns `alignmentPct: 0` when a user has
  no votes (should be null) and reads votes live from the Congress API rather than `kind`.

## ⛳ Status (2026-09-10)
**✅ All below merged to `main` and verified on production.**
- `ebdd321` — the fabricated "Your Impact" donut and hardcoded contacts are gone (real
  delegation alignment or "Not enough overlap yet"); AI confidence is null when missing, not 70.
  **§6.6 and §6.7 of the 2026-09-02 passdown are CLOSED.**
- `370b39d` — "Affects GA" → "Likely affects GA" with the stored `reason` as tooltip; one
  `STATE_IMPACT_HIGH` threshold.
- `19a8a45` / `ada1482` — ZIP lookup returns every district a ZIP spans (21.6% of ZIPs; 109 cross
  a state line). Ambiguous ZIPs ask; cross-state ZIPs show both senator pairs, labelled.
- `1b3a576` — accessibility: `--text-muted` #94A3B8 → #5F6B7E and `--gold-text` → #7E5E12
  (site-wide, both now ≥4.5:1 on every surface); cookie banner is a compact bottom bar that pads
  the body instead of covering the ZIP field; ZIP inputs labelled + `autocomplete="postal-code"`;
  44px header/footer targets. `Logo` now renders the SVG mark only — `/logo-mark.png` was never
  committed and 400'd on every load. Favicon is `app/icon.svg`.
- `2f48a32` — **new landing hero, "Your ZIP is the key"** (`components/landing/CivicHero.tsx` +
  `KeyLock.tsx`, timings in `globals.css` under `.keylock`). Each ZIP digit cuts a tooth; states
  are idle → turning (lookup in flight, key already travelling) → unlocked (key seats, dome
  shackle lifts, results fade in). Split enter/exit timing, transforms only, reduced-motion safe.
  Landing header is navy to match. Lookup/ask/cross-state logic unchanged.

- `3377099` — after a four-voice design council review: hero a11y (one `role="status"`
  region announces loading / district ask / delegation / errors; focus moves to the delegation
  heading after a pick and back to the first option on "change district"; `aria-invalid` +
  error #FFB4A8 8.5:1; result blocks `inert` while fading; cookie bar sets
  `scroll-padding-bottom`). Logo redrawn as a SOLID Capitol dome (the colonnade strokes read as
  jail bars); `Logo.tsx` exports `DOME_SHACKLE_PATH`/`KEYHOLE_PATH`, which `KeyLock.tsx` reuses.
  Dropped the unsourced "all 537 members" (now "every current member of Congress").
  **Open:** the key's bow in `KeyLock.tsx` is still the old stroked dome — match it to the
  solid mark. **Tagline pending the user's pick** — council rejected "Understand your impact"
  (it reasserts the personal-impact claim removed from the dashboard); top option
  "Do your reps vote like you?", button "Find my reps".

**UI redesign is back ON, at the user's request** — this supersedes the 2026-07-05 "cancelled / do
not resume UI work" note below. Direction chosen by the user: the Capitol-dome lock as the mark and
the ZIP-cut key as the hero (mockups: "The Lock Studies" → "The Dome and the Key").
**Next candidates:** nav logo → the refined dome-shackle drawing (touches dashboard + legal
layouts too, ask first); the rest of the landing page (feature cards and "Three steps" repeat each
other; blue→red CTA gradient reads partisan); "Meet the Founder" section (needs the user's bio).
**Gotcha:** `next lint` has no ESLint config here — running it opens an interactive setup and
rewrites `tsconfig.json`. Don't run it; if it happens, restore with `git show HEAD:tsconfig.json`.

## ⛳ Status (2026-09-02)
**✅ SHIPPED AND VERIFIED IN PRODUCTION** — `main` @ `19bd223`, confirmed on the live H.R. 3633 page.
Three money figures on the bill page each stated something untrue while being accurately transcribed:
LDA dollars read as per-bill spend; FEC donor figures read as *companies* donating (legally impossible —
they are contributions from individuals who list that employer); and 10 filings sat under a "32 lobbying
firms" badge with nothing labelling the cap. All three now carry the qualifier the API already provided.
Also fixed: the FEC cycle label could be two years stale. Also shipped: `package-lock.json` +
`engines: node 24.x` — **note this switched Vercel to `npm ci`**, which fails the build if the lockfile and
`package.json` disagree; commit them together. Full detail: latest passdown §3, §5.1.

**🔴 OPEN — the worst finding, from the closing sweep:** the dashboard's "Your Impact" card shows a big
"Voting Alignment" donut whose value is `totalVotes / (totalVotes + 5)` — a curve over the user's own vote
count, with **no second party in the formula**. It is not alignment with anyone. Same card: "Bills you've
influenced" is just the vote count, and "Representative contacts" is a hardcoded `0`. A real alignment
calc already exists in `lib/services/alignmentService.ts` and renders honestly two cards away. See passdown §6.6.

**🟠 OPEN:** `"78% confidence"` on bill impacts is the LLM rating itself, and `impact.confidence || 70`
turns a missing value into a plausible one. Passdown §6.7.

## ⛳ Status (2026-08-24)
**🔴 AI analysis is DOWN — Anthropic credit balance exhausted since Aug 5.** Not a code bug: top up at console.anthropic.com → Plans & Billing (enable auto-reload). Everything else below is healthy.

A data-correctness sweep on 2026-08-24 fixed six silent wrong-data bugs (cross-Congress lobbying attribution, senators labeled "Rep.", inverted chamber logic, dead news linking, a sync that could never finish, and a sync that overwrote verified counts with zeros). See the latest passdown — especially §5 Learnings, which generalizes the pattern.

### Previously (2026-07-05): no blocking actions
All prior "do first" items are DONE: pushes ✅, **Clerk key rotated + verified live** ✅,
FEC + Resend keys set (donor figures verified rendering) ✅, failing daily Vercel crons removed ✅,
`/elections` static fallback ✅, AI summary refresh bug fixed + nightly pre-warm running
(782/3145 analyzed, prominent bills first) ✅, PR #13 (roster/auth fixes) + PR #14
(attendance records) merged ✅.
**UI redesign work is CANCELLED by the user** — the Broadsheet *tokens* landed (additive,
`docs/design-system.md`) but no page redesigns; the `landing-broadsheet` branch is PARKED,
do NOT merge or resume UI work unprompted. Next candidate: soft launch to real users.

## State of play (all live unless noted)
- **News:** curated RSS (primary) + Newsdata (backup) → `/api/sync-news` → `BillNewsArticle` → `/news` (PressFeed, lean filter), dashboard teaser, bill cards. Daily cron job added. Verified: balanced L15/C10/R15.
- **Community:** usernames + moderation (`/moderation`), share-your-vote card, discussions. **Live chat removed** (redundant).
- **Consolidation done:** retired `/voting-records`→`/scorecards`, removed `WelcomeGuide`, removed duplicate vote-stats card.
- **Hardening done:** lean-label methodology owned; feed-health logging; **first unit tests + CI (green)**; `/news` section divider.

## Council open list (next candidates)
1. ~~Lean methodology~~ ✅ 2. ~~Clerk rotation~~ ✅ 3. ~~Feed-health~~ ✅ 4. ~~Tests~~ ✅ 5. ~~/news identity~~ ✅
→ Net remaining: optional **Terms ToS trademark clause** (offered, not yet drafted).

## Operate the news feed
- Manual: `/sync-admin` → enter `CRON_SECRET` (field clears on reload!) → "Sync Press Coverage".
- Auto: daily via `.github/workflows/sync-bills.yml` `sync-news` job.

## Don't relearn these
- GDELT live API 429s from Vercel IPs (→504); NewsAPI.org free = localhost-only; Newsdata free = aggregator-heavy (backup only).
- Daily GH workflow calls sync endpoints DIRECTLY (not the orchestrator) — add new syncs there too.
- All sync routes share one auth gate: `import { checkSyncAuth } from '@/lib/auth/syncAuth'`. Never re-roll an inline `Bearer ${CRON_SECRET}` check — that's the bypass we just fixed (returns true when the env var is unset).
- Append-only syncs leave the dead behind: `sync-representatives` needed a `notIn(seen)` retire step (guarded by a min-count). Any table mirroring an upstream "current" set needs the same.
