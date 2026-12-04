/**
 * "Meet your delegation": each member's chamber, how long they've served in
 * it, committee assignments and top employers of their individual donors.
 * Used by /meet-your-delegation and the one-off email after a new Congress
 * is sworn in (/api/cron/new-delegation). Public-record facts only.
 */
import { unstable_cache } from 'next/cache'
import prisma from '@/lib/prisma'
import { getTopDonorsForCandidate, type FECDonor } from '@/lib/api/fec'
import { congressForDate } from '@/lib/bill-status'
import { rostersFor, delegationFrom } from '@/lib/data/delegation'

/** Jan 3 of the sitting Congress's first year (2025 for the 119th). */
export function congressStartYear(congress: number = congressForDate()): number {
  return 1789 + 2 * (congress - 1)
}

export interface MeetMember {
  bioguideId: string
  fullName: string
  party: string
  chamber: 'Senate' | 'House'
  sinceYear: number | null
  isNew: boolean            // first year in this chamber = this Congress's first year
  committees: string[]
  donors: { employers: FECDonor[]; cycle: string } | null
}

// FEC is slow and rate-limited; employers move once a quarter at most.
const donorsFor = unstable_cache(
  async (fecIds: string[], committeeIds: string[], chamber: string) => {
    try {
      const r = await getTopDonorsForCandidate(fecIds, committeeIds, chamber)
      return r ? { employers: r.donors.slice(0, 3), cycle: r.cycle } : null
    } catch { return null }
  },
  ['meet-delegation-donors'],
  { revalidate: 86400 },
)

export async function meetDelegation(state: string, district: string | null): Promise<MeetMember[]> {
  const rosters = await rostersFor([state])
  const members = delegationFrom(rosters.get(state) ?? [], district)
  if (members.length === 0) return []
  const rows = await prisma.representative.findMany({
    where: { bioguideId: { in: members.map(m => m.bioguideId) } },
    select: { bioguideId: true, committees: true, fecIds: true, fecCommitteeIds: true, firstYearInChamber: true },
  })
  const byId = new Map(rows.map(r => [r.bioguideId, r]))
  const start = congressStartYear()
  return Promise.all(members.map(async m => {
    const r = byId.get(m.bioguideId)
    const sinceYear = r?.firstYearInChamber ?? null
    return {
      ...m,
      sinceYear,
      isNew: sinceYear === start,
      committees: r?.committees ?? [],
      donors: r && (r.fecIds.length || r.fecCommitteeIds.length)
        ? await donorsFor(r.fecIds, r.fecCommitteeIds, m.chamber) : null,
    }
  }))
}

export const fmtUsd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
