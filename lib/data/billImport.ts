// Fetch one bill from Congress.gov and turn it into a Bill row.
// Shared by the bill sync (app/api/sync-bills) and the vote sync, which uses
// importMissingBill when a roll call names a bill we don't have — the bill
// sync only sees bills with recent activity, so older bills that later got a
// floor vote were never stored and their roll calls were dropped (~90 Senate
// roll calls in the 119th, found 2026-12-04).
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { normalizeBillStatus, maxStatus, statusFromHistory, statusRank } from '@/lib/bill-status'

const CONGRESS_API_BASE = 'https://api.congress.gov/v3'
const apiKey = () => process.env.CONGRESS_API_KEY

export async function fetchBillDetails(congress: number, billType: string, billNumber: string) {
  try {
    const url = `${CONGRESS_API_BASE}/bill/${congress}/${billType.toLowerCase()}/${billNumber}?api_key=${apiKey()}&format=json`
    // A hung upstream used to stall the whole request until Vercel killed it.
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return null
    const data = await res.json()
    return data.bill ?? null
  } catch {
    return null
  }
}

// A latest action like "Motion to reconsider laid on the table Agreed to
// without objection." is the procedural tail after a floor vote: it names no
// stage, so on its own it reads as "introduced". An existing row keeps its
// stored status (maxStatus), but a bill first seen at that point — three House
// resolutions after the Nov 2026 outage — was stored as Introduced although
// the House had agreed to it. For those, read the full action history.
const STAGELESS_TAIL = /motion to reconsider|laid on the table/i

async function fetchActionTexts(congress: number, billType: string, billNumber: string): Promise<string[] | null> {
  try {
    const url = `${CONGRESS_API_BASE}/bill/${congress}/${billType.toLowerCase()}/${billNumber}/actions?limit=250&api_key=${apiKey()}&format=json`
    // A hung upstream used to stall the whole request until Vercel killed it.
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return null
    const data = await res.json()
    return (data.actions ?? []).map((a: any) => a?.text).filter((t: unknown): t is string => typeof t === 'string')
  } catch {
    return null
  }
}

/**
 * Bill row data from a Congress.gov bill detail (`src`). `listItem` is the
 * list-endpoint entry when there is one (a few fallbacks). Throws when the
 * detail lacks an introduction date, so a caller never stamps a fake one.
 */
export async function buildBillData(
  src: any, billCongress: string, billType: string, billNumber: string, listItem: any = {},
) {
  if (!src.introducedDate) throw new Error('Detail has no introducedDate; skipped')
  const origin = src.originChamber ?? listItem.originChamber
  let status = normalizeBillStatus(src.latestAction?.text, src.laws, origin)
  if (STAGELESS_TAIL.test(src.latestAction?.text ?? '') && statusRank(status) < statusRank('passed_chamber')) {
    const texts = await fetchActionTexts(Number(billCongress), billType, billNumber)
    if (texts?.length) status = maxStatus(status, statusFromHistory(texts, src.laws, origin))
  }

  return {
    congress: billCongress,
    billType,
    billNumber,
    title: src.title ?? listItem.title ?? 'Untitled',
    // NOT a Congress.gov field. Verified against the live API: the bill
    // object exposes `title`, `titles` (a sub-resource link), and no
    // `shortTitle` — so the sync used to write null, which is why the
    // column is empty on most rows. It's now left out entirely so a
    // popular name set by hand (H.R. 1 → "One Big Beautiful Bill Act",
    // whose official title is only the reconciliation wording) survives
    // re-syncs. Search matches it; the list shows it in place of `title`.
    // Only write a summary Congress.gov actually returned — a missing one
    // must not erase a stored official summary (see H.R. 1).
    ...(src.summaries?.[0]?.text ? { summary: src.summaries[0].text } : {}),
    introducedDate: new Date(src.introducedDate),
    latestActionDate: src.latestAction?.actionDate ? new Date(src.latestAction.actionDate) : null,
    latestActionText: src.latestAction?.text ?? null,
    status,
    originChamber: src.originChamber ?? listItem.originChamber ?? 'House',
    policyArea: src.policyArea?.name ?? listItem.policyArea?.name ?? null,
    // Official term from Congress.gov; replaces any earlier AI guess.
    policyAreaSource: (src.policyArea?.name ?? listItem.policyArea?.name) ? 'congress' : null,
    subjects: [],
    sponsors: src.sponsors?.length
      ? src.sponsors.map((s: any) => ({
          bioguideId: s.bioguideId ?? '',
          firstName: s.firstName ?? '',
          lastName: s.lastName ?? '',
          party: s.party ?? '',
          state: s.state ?? '',
        }))
      : [],
    cosponsors: Prisma.JsonNull,
    actions: Prisma.JsonNull,
  }
}

/**
 * Create a bill we don't have yet, from Congress.gov. Returns the row (or the
 * existing one if another run created it first), or null if Congress.gov has
 * no usable record — the caller then skips the roll call as before.
 */
export async function importMissingBill(
  congress: string, billType: string, billNumber: string,
): Promise<{ id: string; title: string } | null> {
  if (!apiKey()) return null
  const src = await fetchBillDetails(Number(congress), billType, billNumber)
  if (!src) return null
  let data
  try {
    data = await buildBillData(src, congress, billType, billNumber)
  } catch {
    return null
  }
  try {
    return await prisma.bill.create({ data, select: { id: true, title: true } })
  } catch (e) {
    // Unique (congress, billType, billNumber): created meanwhile — use that row.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return prisma.bill.findUnique({
        where: { congress_billType_billNumber: { congress, billType, billNumber } },
        select: { id: true, title: true },
      })
    }
    throw e
  }
}
