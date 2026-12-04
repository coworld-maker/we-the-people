/**
 * A delegation (2 senators + 1 House member) from a state + district, using
 * the current roster. Used by the digest emails; the landing lookup has the
 * same rule inline in /api/landing/reps-by-zip.
 */
import prisma from '@/lib/prisma'
import { abbrToName } from '@/lib/utils/state-codes'

export interface DelegationMember {
  bioguideId: string
  fullName: string
  party: string
  chamber: 'Senate' | 'House'
}

interface RosterRow { bioguideId: string; fullName: string; party: string; chamber: string; district: string | null; state: string }

export function houseFor<T extends { chamber: string; district: string | null }>(roster: T[], district: string): T | null {
  const house = roster.filter(r => r.chamber === 'House')
  if (district === '0') return house[0] ?? null // at-large states have one member
  const want = district.replace(/^0+/, '')
  return house.find(r => String(r.district ?? '').replace(/^0+/, '') === want) ?? null
}

/** Rosters for many states in one query, keyed by 2-letter code. */
export async function rostersFor(states: string[]): Promise<Map<string, RosterRow[]>> {
  const full = Array.from(new Set(states)).map(s => abbrToName(s) ?? s)
  const rows = (await prisma.representative.findMany({
    where: { state: { in: full }, currentTerm: true },
    select: { bioguideId: true, fullName: true, party: true, chamber: true, district: true, state: true },
  })) as RosterRow[]
  const out = new Map<string, RosterRow[]>()
  for (const s of new Set(states)) {
    const name = abbrToName(s) ?? s
    out.set(s, rows.filter(r => r.state === name))
  }
  return out
}

export function delegationFrom(roster: RosterRow[], district: string | null): DelegationMember[] {
  const pick = (r: RosterRow, chamber: 'Senate' | 'House'): DelegationMember =>
    ({ bioguideId: r.bioguideId, fullName: r.fullName, party: r.party, chamber })
  const senators = roster.filter(r => r.chamber === 'Senate').map(r => pick(r, 'Senate'))
  const house = district != null ? houseFor(roster, district) : null
  return house ? [...senators, pick(house, 'House')] : senators
}
