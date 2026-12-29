/**
 * Who reported lobbying on a bill: saving what the LDA sync finds, and reading
 * it back for the bill page and the home page. Pages only ever read from here;
 * the outside lookups happen in /api/sync-lobbying.
 */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import type { LobbyingResult } from '@/lib/api/lda'
import { congressForDate } from '@/lib/bill-status'

const DAY = 86_400_000

export interface LobbyingRow {
  registrant: string
  client: string
  snippet: string
  periods: number
  latestPeriod: string | null
  filingUrl: string | null
}

const ROW_SELECT = {
  registrant: true, client: true, snippet: true, periods: true, latestPeriod: true, filingUrl: true,
} as const

// One fixed, neutral order everywhere, and the page says what it is: those who
// reported on the bill in the most quarters first, then alphabetical. Never
// hand-picked, never by size or by who is well known.
const ROW_ORDER: Prisma.LobbyingRegistrationOrderByWithRelationInput[] = [
  { periods: 'desc' }, { client: 'asc' }, { registrant: 'asc' },
]

// ── Saving ───────────────────────────────────────────────────────────────────

const rowKey = (r: { registrant: string; client: string }) => `${r.registrant}|${r.client}`
const sameRow = (a: LobbyingRow, b: LobbyingRow) =>
  a.snippet === b.snippet && a.periods === b.periods &&
  a.latestPeriod === b.latestPeriod && a.filingUrl === b.filingUrl

/** Below this many, a drop to zero could be a real correction. */
const SUSPECT_ZERO_FROM = 4

/**
 * Store one bill's lookup. Returns whether anything a page shows changed, so
 * callers only rebuild pages that need it.
 *
 *  - complete lookup: the stored names become exactly what was found.
 *  - partial lookup (page budget ran out): found names are added, none removed;
 *    the ones we didn't reach are still true.
 *  - an empty answer for a bill that had several: filings don't vanish, so it is
 *    treated as a failed lookup ('suspect') and nothing is touched.
 */
export async function saveLobbying(
  bill: { id: string; lobbyingFirmCount: number | null; lobbyingCountPartial: boolean },
  result: LobbyingResult,
  checkedAt: Date = new Date(),
): Promise<{ status: 'saved' | 'suspect'; changed: boolean; count: number }> {
  const before = bill.lobbyingFirmCount ?? 0
  if (result.registrations.length === 0 && before >= SUSPECT_ZERO_FROM) {
    return { status: 'suspect', changed: false, count: before }
  }

  return prisma.$transaction(async tx => {
    const stored = await tx.lobbyingRegistration.findMany({
      where: { billId: bill.id }, select: { id: true, ...ROW_SELECT },
    })
    const old = new Map(stored.map(r => [rowKey(r), r]))
    // A partial lookup may have missed a pair's earlier quarters, so it can
    // raise the stored number of quarters but never lower it.
    const found = new Map(result.registrations.map(r => [rowKey(r), result.complete ? r : {
      ...r, periods: Math.max(r.periods, old.get(rowKey(r))?.periods ?? 0),
    }]))

    const stale = [...found].filter(([k, r]) => old.has(k) && !sameRow(old.get(k)!, r)).map(([k]) => old.get(k)!.id)
    const gone = result.complete ? stored.filter(r => !found.has(rowKey(r))).map(r => r.id) : []
    const write = [...found].filter(([k, r]) => !old.has(k) || !sameRow(old.get(k)!, r)).map(([, r]) => r)

    if (stale.length || gone.length) {
      await tx.lobbyingRegistration.deleteMany({ where: { id: { in: [...stale, ...gone] } } })
    }
    if (write.length) {
      await tx.lobbyingRegistration.createMany({
        data: write.map(r => ({
          billId: bill.id, registrant: r.registrant, client: r.client, snippet: r.snippet,
          periods: r.periods, latestPeriod: r.latestPeriod, filingUrl: r.filingUrl,
        })),
        skipDuplicates: true,
      })
    }

    // A partial lookup never lowers the number either: `before` was counted.
    const names = result.complete ? found.size : new Set([...old.keys(), ...found.keys()]).size
    const count = result.complete ? names : Math.max(names, before)
    const partial = !result.complete
    await tx.bill.update({
      where: { id: bill.id },
      data: { lobbyingFirmCount: count, lobbyingCountPartial: partial, lobbyingCheckedAt: checkedAt },
    })
    return {
      status: 'saved' as const,
      changed: stale.length + gone.length + write.length > 0 ||
        bill.lobbyingFirmCount !== count || bill.lobbyingCountPartial !== partial,
      count,
    }
  }, { timeout: 30_000 })
}

// ── Deciding what to re-check ────────────────────────────────────────────────

/**
 * The latest quarterly deadline whose filings should be in by now. Reports are
 * due 20 days after each quarter ends (Jan, Apr, Jul and Oct 20); a day later
 * they are posted.
 */
export function lastFilingDeadline(now: Date = new Date()): Date {
  const y = now.getUTCFullYear()
  const dates = [Date.UTC(y - 1, 9, 21), ...[0, 3, 6, 9].map(m => Date.UTC(y, m, 21))]
  return new Date(Math.max(...dates.filter(t => t <= now.getTime())))
}

/** A Congress's last filings: the January after it ends. Nothing new after that. */
function finalDeadline(congress: number): Date {
  return new Date(Date.UTC(1789 + 2 * congress, 0, 21))
}

/**
 * Bills due a lookup: never checked, or not since the last filing deadline.
 * The nightly job used to stop at "never checked", so a bill counted once kept
 * that number for good. Bills with no lobbying are re-checked only while they
 * are moving; the rest would crowd out bills people read.
 */
export function dueForCheck(now: Date = new Date()): Prisma.BillWhereInput {
  const deadline = lastFilingDeadline(now)
  const current = congressForDate(now)
  const moving = new Date(now.getTime() - 180 * DAY)
  return {
    OR: [
      { lobbyingFirmCount: null },
      {
        AND: [
          { OR: [{ lobbyingFirmCount: { gt: 0 } }, { latestActionDate: { gte: moving } }] },
          {
            OR: [
              { lobbyingCheckedAt: null },
              ...[current, current - 1, current - 2].map(c => ({
                congress: String(c),
                lobbyingCheckedAt: { lt: new Date(Math.min(deadline.getTime(), finalDeadline(c).getTime())) },
              })),
            ],
          },
        ],
      },
    ],
  }
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** How many rows are built into the page; the rest load when asked for. */
export const PAGE_ROWS = 10

/** The bill's registrations in page order. null = the lookup failed. */
export async function lobbyingRows(billId: string, take?: number): Promise<LobbyingRow[] | null> {
  try {
    return await prisma.lobbyingRegistration.findMany({
      where: { billId }, select: ROW_SELECT, orderBy: ROW_ORDER, ...(take ? { take } : {}),
    })
  } catch (e) {
    console.error('[lobbyingRows]', e)
    return null
  }
}

/** The first `n` different clients, in page order, exactly as filed. */
export function leadClients(rows: LobbyingRow[], n = 3): string[] {
  return [...new Set(rows.map(r => r.client))].slice(0, n)
}

// ── The home page's example ──────────────────────────────────────────────────

/** Fewer than this and the example says little. */
const FEATURE_MIN = 10
/** The home page takes turns among this many. */
const FEATURE_POOL = 8

const FEATURE_SELECT = {
  id: true, congress: true, billType: true, billNumber: true, title: true, shortTitle: true,
  lobbyingFirmCount: true, lobbyingCountPartial: true,
} as const

/**
 * The bill or law the home page leads with: one of the eight with the most
 * lobbying registrations, a different one each week, so nobody picks it.
 *
 * An open bill of the sitting Congress when there is one that is still moving.
 * Otherwise a law: when a Congress ends its unfinished bills die, and the new
 * one has no filings until late April. (This used to take the most lobbied
 * "open" bill, which was S. 2296, a defense bill whose final version had
 * already become law under another number.)
 */
export async function featuredLobbying(now: Date = new Date()) {
  const current = congressForDate(now)
  const pool = (where: Prisma.BillWhereInput) => prisma.bill.findMany({
    where: { ...where, lobbyingFirmCount: { gte: FEATURE_MIN }, lobbyingRegistrations: { some: {} } },
    orderBy: [{ lobbyingFirmCount: 'desc' }, { id: 'asc' }],
    take: FEATURE_POOL,
    select: FEATURE_SELECT,
  })

  let isLaw = false
  let bills = await pool({
    congress: String(current),
    status: { notIn: ['enacted', 'failed', 'vetoed'] },
    latestActionDate: { gte: new Date(now.getTime() - 120 * DAY) },
  })
  if (bills.length === 0) {
    isLaw = true
    bills = await pool({ congress: String(current), status: 'enacted' })
    // A lone early law would sit there for months; last Congress's list is better.
    if (bills.length < 3) {
      const previous = await pool({ congress: String(current - 1), status: 'enacted' })
      if (previous.length > 0) bills = previous
    }
  }
  if (bills.length === 0) return null

  const bill = bills[Math.floor(now.getTime() / (7 * DAY)) % bills.length]
  const rows = await lobbyingRows(bill.id, PAGE_ROWS)
  return {
    bill,
    isLaw,
    count: bill.lobbyingFirmCount ?? 0,
    partial: bill.lobbyingCountPartial,
    clients: leadClients(rows ?? []),
  }
}
