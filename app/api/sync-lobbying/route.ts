// Syncs LDA lobbying firm counts for all bills in the DB.
// Triggered by cron or manually: POST /api/sync-lobbying with Bearer CRON_SECRET.
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { getLobbyingFirmCount } from '@/lib/api/lda'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { refreshBillPage } from '@/lib/data/refreshBillPages'

const LDA_API_KEY = process.env.LDA_API_KEY

// Without a key: 15 req/min → ~4s between calls. With key: 120 req/min → ~0.5s.
// NB: each bill now costs TWO API calls (one per year of its Congress), so the
// effective request rate is double the per-bill rate.
// Measured: at 1100ms (~90 req/min) LDA still rate-limited ~65% of lookups,
// so the effective ceiling is well below the documented keyed 120/min. 2200ms
// (~55 req/min) trades throughput for lookups that actually succeed.
const DELAY_MS = LDA_API_KEY ? 2200 : 8200

export const maxDuration = 300

// Stop starting new bills past this point so the function returns a real result
// instead of being killed at maxDuration. Previously the route looped over ALL
// ~4,400 bills with no cursor and no budget: at 4.1s/bill that needs ~5 hours
// against a 300s ceiling, so it always died mid-run and every retry reprocessed
// the same first ~70 bills. It could never finish, which is why it was never
// scheduled. Now it's bounded and resumable via ?offset=.
// A bill can now take many pages (the API serves 25 filings a page), so the
// budget for STARTING a bill leaves room for the longest one to finish:
// 170s + PAGE_BUDGET pages × DELAY_MS (~110s) stays under maxDuration.
const TIME_BUDGET_MS = 170_000
const PAGE_BUDGET = Math.max(5, Math.floor(110_000 / DELAY_MS))

const CEREMONIAL = ['HRES', 'SRES', 'HCONRES', 'SCONRES']

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function GET(req: NextRequest) {
  return POST(req)
}

export async function POST(req: NextRequest) {
  if (!checkSyncAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const body = await req.json().catch(() => ({} as Record<string, unknown>))
  const { searchParams } = new URL(req.url)
  const offset = Math.max(Number(body.offset ?? searchParams.get('offset')) || 0, 0)
  const limit = Math.min(Math.max(Number(body.limit ?? searchParams.get('limit')) || 50, 1), 400)
  // Recheck modes re-count bills that already have a stored count:
  //  - minCount: stored with at least this many (repairs counts taken before
  //    pagination, which stopped at 25 filings a year);
  //  - acronymTitles: bills titled by an acronym ("BINSA Act"), whose
  //    spelled-out filings namesOtherBill used to throw away.
  // Both page with an id cursor (afterId), not an offset: a recount can LOWER a
  // count below minCount, which shrinks the set and made offsets skip bills.
  const minCount = Number(body.minCount ?? searchParams.get('minCount')) || 0
  const acronymTitles = Boolean(body.acronymTitles ?? searchParams.get('acronymTitles'))
  const afterId = String(body.afterId ?? searchParams.get('afterId') ?? '')
  const recheck = minCount > 0 || acronymTitles

  try {
    // Default: only bills we've never successfully checked (count IS NULL).
    // Rate-limited lookups are skipped rather than written, so without this
    // filter every run would restart at the same already-checked bills and
    // re-skip them, and the backlog would never drain. Ceremonial resolutions
    // are excluded — they're essentially never lobbied and would starve the
    // bills users actually read.
    const acronymIds = acronymTitles
      ? (await prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Bill"
          WHERE title ~ '(^|[^A-Za-z0-9])[A-Z][A-Z0-9]{2,}([^A-Za-z0-9]|$)'
             OR coalesce("shortTitle", '') ~ '(^|[^A-Za-z0-9])[A-Z][A-Z0-9]{2,}([^A-Za-z0-9]|$)'`
        ).map(r => r.id)
      : null
    // With both recheck modes on, a bill qualifies by EITHER (union): an
    // acronym-titled bill with 3 firms needs fixing as much as a big bill.
    const recheckEither = [
      ...(minCount > 0 ? [{ lobbyingFirmCount: { gte: minCount } }] : []),
      ...(acronymIds ? [{ id: { in: acronymIds } }] : []),
    ]
    const where = {
      billType: { notIn: CEREMONIAL },
      ...(recheck ? { OR: recheckEither } : { lobbyingFirmCount: null }),
      ...(recheck && afterId ? { id: { gt: afterId } } : {}),
    }
    const [bills, total] = await Promise.all([
      prisma.bill.findMany({
        where,
        select: { id: true, billType: true, billNumber: true, congress: true, title: true, shortTitle: true },
        orderBy: recheck
          ? [{ id: 'asc' as const }]
          : [{ latestActionDate: { sort: 'desc' as const, nulls: 'last' as const } }, { id: 'asc' as const }],
        skip: recheck ? 0 : offset,
        take: limit,
      }),
      prisma.bill.count({ where }),
    ])

    let updated = 0
    let errors = 0
    let processed = 0
    let skipped = 0
    let partial = 0

    for (let i = 0; i < bills.length; i++) {
      if (Date.now() - started > TIME_BUDGET_MS) break
      const bill = bills[i]
      // Throttle between calls only — no trailing delay after the last bill.
      if (i > 0) await delay(DELAY_MS)
      try {
        const result = await getLobbyingFirmCount(
          bill.billType, bill.billNumber, bill.congress, [bill.title, bill.shortTitle],
          { maxPages: PAGE_BUDGET, pageDelayMs: DELAY_MS },
        )
        if (result === null) {
          // Lookup failed (usually rate-limited) — leave the stored value alone.
          // Writing 0 here previously erased verified counts.
          skipped++
        } else {
          // partial: the page budget ran out, so the count is a floor and the
          // UI shows it as "N+".
          await prisma.bill.update({
            where: { id: bill.id },
            data: { lobbyingFirmCount: result.count, lobbyingCountPartial: result.partial },
          })
          refreshBillPage(bill)
          updated++
          if (result.partial) partial++
        }
      } catch {
        errors++
      }
      processed++
    }

    const nextOffset = offset + processed
    // Recheck modes: `total` is what was left after afterId, so more remain
    // when we processed fewer than that.
    const lastId = processed > 0 ? bills[processed - 1].id : afterId
    const nextAfterId = recheck && processed > 0 && processed < total ? lastId : null
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      offset: recheck ? undefined : offset,
      afterId: recheck ? afterId || null : undefined,
      processed,
      updated,
      skipped,
      partial,
      errors,
      minCount: minCount || undefined,
      acronymTitles: acronymTitles || undefined,
      total,
      nextOffset: !recheck && nextOffset < total ? nextOffset : null,
      nextAfterId,
      elapsedMs: Date.now() - started,
    })
  } catch (e) {
    console.error('[sync-lobbying]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
