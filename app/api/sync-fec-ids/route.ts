// Syncs FEC candidate IDs from unitedstates/congress-legislators into the Representative table.
// Triggered by cron or manually: POST /api/sync-fec-ids with Bearer CRON_SECRET.
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { getCurrentPrincipalCommittees, getTopDonorsByEmployer } from '@/lib/api/fec'
import { checkSyncAuth } from '@/lib/auth/syncAuth'

// NOTE: the repo publishes JSON via GitHub Pages, not raw.githubusercontent
// (the old raw/main/*.json path now 404s — which silently broke this sync).
const LEGISLATORS_URL =
  'https://unitedstates.github.io/congress-legislators/legislators-current.json'

export const maxDuration = 300

// Stop well short of Vercel's 300s function ceiling and return partial progress
// instead of letting the run hit a 504. At 02:00 UTC every sync job hammers the
// Supabase pooler at once, so the (previously sequential) per-rep work could
// crawl past the limit — that was the recurring FUNCTION_INVOCATION_TIMEOUT.
const TIME_BUDGET_MS = 250_000
// Write fecIds with bounded concurrency rather than ~535 sequential round-trips.
const DB_CONCURRENCY = 25
// Every rep's committees are re-checked at least once per this many days.
const ROTATION_DAYS = 30
// Donor employers change when a campaign files, quarterly at most.
const EMPLOYERS_MAX_AGE_DAYS = 14

interface Legislator {
  id: { bioguide?: string; fec?: string[] }
  name: { official_full?: string; first?: string; last?: string }
}

export async function GET(req: NextRequest) {
  return POST(req)
}

export async function POST(req: NextRequest) {
  if (!checkSyncAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const startedAt = Date.now()

  try {
    const res = await fetch(LEGISLATORS_URL, { next: { revalidate: 86400 }, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`Failed to fetch legislators: ${res.status}`)
    const legislators: Legislator[] = await res.json()

    const bioguideToFec = new Map<string, string[]>()
    for (const leg of legislators) {
      const bioguide = leg.id?.bioguide
      const fecIds = leg.id?.fec ?? []
      if (bioguide && fecIds.length > 0) {
        bioguideToFec.set(bioguide, fecIds)
      }
    }

    // Only update reps that have FEC IDs available
    const reps = await prisma.representative.findMany({
      where: { currentTerm: true },
      select: { id: true, bioguideId: true, chamber: true, fecIds: true, fecCommitteeIds: true },
    })

    const targets = reps
      .map(rep => ({ rep, fecIds: bioguideToFec.get(rep.bioguideId) }))
      .filter((t): t is { rep: (typeof reps)[number]; fecIds: string[] } =>
        Array.isArray(t.fecIds) && t.fecIds.length > 0
      )

    // ── 1. Write fecIds for every mapped rep (cheap, static source) ──────────
    // Bounded-concurrency batches instead of ~535 sequential round-trips — the
    // sequential version was the slow path that tripped the 300s timeout when
    // the pooler was busy. Only fecIds is written here so we never clobber an
    // existing fecCommitteeIds with an empty array.
    let updated = 0
    for (let i = 0; i < targets.length; i += DB_CONCURRENCY) {
      const chunk = targets.slice(i, i + DB_CONCURRENCY)
      await Promise.all(
        chunk.map(({ rep, fecIds }) =>
          prisma.representative.update({ where: { id: rep.id }, data: { fecIds } })
        )
      )
      updated += chunk.length
    }

    // ── 2. Committee pre-fetch (external FEC API — the slow part) ─────────────
    // The bill page shows donors to fecCommitteeIds[0], so it must be the
    // principal committee of the office the member holds NOW, newest cycle
    // first. Previously this took the first two candidate ids in
    // congress-legislators order (oldest first) and only ever filled empty
    // rows, so 50 members (mostly House→Senate movers) were stuck on a closed
    // or old-office committee: empty panels or the wrong campaign's donors.
    // Refetch when:
    //   - no committees are stored yet;
    //   - the candidate ids changed (e.g. a new Senate id after a House member
    //     runs for Senate);
    //   - it's the rep's turn in a 30-day rotation, which catches a new
    //     principal committee registered under an unchanged candidate id.
    // Bounded by the time budget; anything not reached is picked up next run.
    let committeesFetched = 0
    let committeeBudgetHit = false
    if (process.env.OPEN_FEC_API_KEY) {
      const sameIds = (a: string[], b: string[]) =>
        a.length === b.length && [...a].sort().join() === [...b].sort().join()
      const rotationSlot = Math.floor(Date.now() / 86_400_000) % ROTATION_DAYS
      const needCommittees = targets.filter(({ rep, fecIds }, i) =>
        !rep.fecCommitteeIds?.length ||
        !sameIds(rep.fecIds ?? [], fecIds) ||
        i % ROTATION_DAYS === rotationSlot
      )
      for (const { rep, fecIds } of needCommittees) {
        if (Date.now() - startedAt > TIME_BUDGET_MS) {
          committeeBudgetHit = true
          break
        }
        let committeeIds: string[] | null = null
        try {
          // null = a lookup failed; keep what's stored rather than writing a
          // partial list.
          committeeIds = await getCurrentPrincipalCommittees(fecIds, rep.chamber)
          committeesFetched++
        } catch {
          // non-fatal — will be resolved at page-load or on the next run
        }
        if (committeeIds && committeeIds.length > 0) {
          await prisma.representative.update({
            where: { id: rep.id },
            data: {
              fecCommitteeIds: committeeIds,
              // A different campaign: its donors are not the ones we stored.
              ...(committeeIds[0] !== rep.fecCommitteeIds?.[0] ? { topEmployersAt: null } : {}),
            },
          })
        }
      }
    }

    // ── 3. Top donor employers, stored for the bill pages ─────────────────────
    // Oldest first, never-checked before that; whatever the budget doesn't
    // reach comes first next time. A failed lookup keeps what is stored.
    let employersFetched = 0
    let employersFailed = 0
    let failedInARow = 0
    if (process.env.OPEN_FEC_API_KEY) {
      const due = await prisma.representative.findMany({
        where: {
          currentTerm: true,
          fecCommitteeIds: { isEmpty: false },
          OR: [
            { topEmployersAt: null },
            { topEmployersAt: { lt: new Date(startedAt - EMPLOYERS_MAX_AGE_DAYS * 86_400_000) } },
          ],
        },
        orderBy: [{ topEmployersAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
        select: { id: true, fecCommitteeIds: true },
      })
      for (const rep of due) {
        if (Date.now() - startedAt > TIME_BUDGET_MS) break
        const top = await getTopDonorsByEmployer(rep.fecCommitteeIds[0], undefined, true)
        if (!top) {
          // Several in a row means the hourly limit or an outage: stop asking.
          employersFailed++
          if (++failedInARow >= 5) break
          continue
        }
        failedInARow = 0
        await prisma.representative.update({
          where: { id: rep.id },
          data: {
            topEmployers: top.donors.map(d => ({ employer: d.employer, total: d.total, count: d.count })),
            topEmployersCycle: top.cycle,
            topEmployersAt: new Date(),
          },
        })
        employersFetched++
      }
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      employersFetched,
      employersFailed,
      bioguidesMapped: bioguideToFec.size,
      repsUpdated: updated,
      committeesFetched,
      committeeBudgetHit,
    })
  } catch (e) {
    console.error('[sync-fec-ids]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
