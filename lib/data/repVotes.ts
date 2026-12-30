/**
 * Pure helpers for the landing hero's "latest votes on bills" list
 * (GET /api/landing/rep-votes). No DB access here — unit-tested directly.
 */
import { billHref } from '@/lib/data/billSlug'
import { billTldr } from '@/lib/data/billTldr'
import { latestPerMemberBill, normalizeMemberPosition, type MemberPosition } from '@/lib/data/voteKinds'

export const BIOGUIDE_ID = /^[A-Z]\d{6}$/
export const MAX_IDS = 6
export const VOTES_PER_MEMBER = 3

const BILL_CODE_PREFIX: Record<string, string> = {
  HR: 'H.R.', S: 'S.', HRES: 'H.Res.', SRES: 'S.Res.',
  HJRES: 'H.J.Res.', SJRES: 'S.J.Res.', HCONRES: 'H.Con.Res.', SCONRES: 'S.Con.Res.',
}

/** "HR" + "3633" → "H.R. 3633". Unknown types fall back to the raw type. */
export function formatBillCode(billType: string | null | undefined, billNumber: string | number | null | undefined): string {
  const t = (billType ?? '').replace(/[.\s]/g, '').toUpperCase()
  const prefix = BILL_CODE_PREFIX[t] ?? (billType ?? '').trim()
  const n = String(billNumber ?? '').trim()
  return [prefix, n].filter(Boolean).join(' ')
}

/** Calendar year of a session: the 1st Congress's 1st session was 1789. */
export function sessionYear(congress: number, session: number): number {
  return 1789 + (congress - 1) * 2 + (session - 1)
}

/** Official roll-call record, or null when the row lacks what the URL needs. */
export function rollCallUrl(v: {
  chamber: string | null | undefined
  congress: string | number | null | undefined
  session: number | null | undefined
  rollNumber: number | null | undefined
}): string | null {
  const congress = Number(v.congress)
  const { session, rollNumber } = v
  if (!Number.isInteger(congress) || congress < 1 || !session || !rollNumber) return null
  const chamber = (v.chamber ?? '').toLowerCase()
  if (chamber === 'house') {
    return `https://clerk.house.gov/Votes/${sessionYear(congress, session)}${rollNumber}`
  }
  if (chamber === 'senate') {
    const roll = String(rollNumber).padStart(5, '0')
    return `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${roll}.htm`
  }
  return null
}

export function parseIds(raw: string | null | undefined): string[] | null {
  const ids = Array.from(new Set((raw ?? '').split(',').map(s => s.trim()).filter(Boolean)))
  if (ids.length < 1 || ids.length > MAX_IDS) return null
  return ids.every(id => BIOGUIDE_ID.test(id)) ? ids : null
}

export interface VoteRow {
  bioguideId: string
  billId: string
  position: string
  votedAt: Date | null
  chamber: string | null
  rollNumber: number | null
  congress: string | null
  session: number | null
  question: string | null
  bill: {
    congress: string; billType: string; billNumber: string; title: string | null; shortTitle: string | null
    /** Optional: only callers that select it get a plain-language `tldr`. */
    aiSummary?: string | null
  } | null
}

export interface RepVote {
  billId: string
  /** Readable bill page path, e.g. /bills/119-hr-5304. */
  href: string
  code: string
  title: string
  /** AI one-liner (see billTldr); null when there isn't one. Mark it as AI where shown. */
  tldr: string | null
  position: MemberPosition | null
  question: string | null
  votedAt: string | null
  sourceUrl: string | null
}

/**
 * Rows must already be passage-only (ON_THE_BILL). Keeps each member's latest
 * roll call per bill, then that member's `limit` newest. Every requested id
 * gets a key; a member with nothing gets [] (shown as "no recorded votes").
 */
export function pickLatestVotes(ids: string[], rows: VoteRow[], limit = VOTES_PER_MEMBER): Record<string, RepVote[]> {
  const out: Record<string, RepVote[]> = Object.fromEntries(ids.map(id => [id, [] as RepVote[]]))
  const latest = latestPerMemberBill(rows.filter(r => r.bioguideId in out))
    .sort((a, b) => (b.votedAt?.getTime() ?? 0) - (a.votedAt?.getTime() ?? 0))
  for (const r of latest) {
    const list = out[r.bioguideId]
    if (list.length >= limit) continue
    list.push({
      billId: r.billId,
      href: r.bill ? billHref({ id: r.billId, ...r.bill }) : `/bills/${r.billId}`,
      code: r.bill ? formatBillCode(r.bill.billType, r.bill.billNumber) : '',
      title: r.bill?.shortTitle || r.bill?.title || '',
      tldr: billTldr(r.bill?.aiSummary),
      position: normalizeMemberPosition(r.position),
      question: r.question,
      votedAt: r.votedAt ? r.votedAt.toISOString() : null,
      sourceUrl: rollCallUrl(r),
    })
  }
  return out
}

/**
 * What a member's passage vote was FOR, in plain words. Every row in the
 * hero list is a vote on the measure itself (see voteKinds PASSAGE_QUESTIONS);
 * a bare "Yes" next to a title left visitors guessing what "yes" meant.
 */
export function passageAction(question: string | null | undefined): string {
  const q = (question ?? '').toLowerCase()
  if (/\bconcur\b/.test(q)) return "to accept the Senate's changes"
  if (q.includes('resolution') || q.includes('agree')) return 'to adopt'
  return 'to pass'
}

/**
 * "Dec 8, 2026": the day of a roll call in Washington. House votes carry their
 * real time, so an evening vote is already the next day in UTC; Senate votes
 * are stored as a plain day (midnight UTC).
 */
export function voteDay(votedAt: Date | null, chamber: string | null | undefined): string {
  return votedAt?.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    timeZone: chamber?.toLowerCase() === 'house' ? 'America/New_York' : 'UTC',
  }) ?? ''
}

/** "Voted Yes to pass", "Voted No to adopt", "Didn't vote", "Voted Present". */
export function voteSentence(position: MemberPosition | null, question: string | null | undefined): string {
  if (position === 'yea') return `Voted Yes ${passageAction(question)}`
  if (position === 'nay') return `Voted No ${passageAction(question)}`
  if (position === 'present') return 'Voted Present'
  if (position === 'not_voting') return "Didn't vote"
  return 'Position not recorded'
}
