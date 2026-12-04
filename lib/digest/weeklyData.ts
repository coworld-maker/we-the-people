/**
 * Data for the weekly digest (lib/digest/template.ts). The shared part is
 * loaded once per send; the personal part (delegation votes, followed bills)
 * per recipient from data loaded in bulk.
 */
import prisma from '@/lib/prisma'
import { ON_THE_BILL } from '@/lib/data/voteKinds'
import { pickLatestVotes, voteSentence, formatBillCode, passageAction, type VoteRow } from '@/lib/data/repVotes'
import { billPath } from '@/lib/data/billSlug'
import { CEREMONIAL_WHERE } from '@/lib/data/ceremonial'
import { congressForDate, statusRank, billStatusLabel } from '@/lib/bill-status'
import { constitutionLineFor } from '@/lib/data/constitutionLines'
import type { DelegationMember } from '@/lib/data/delegation'
import { MIN_PUBLIC_TALLY, plainSummary, clip, type DigestMovedBill, type DigestQuestion, type DigestVoteLine, type DigestCloseVote } from '@/lib/digest/template'

export const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'
const DAY = 24 * 3600_000

export const fmtDay = (d: Date | null) => d
  ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null

const billSelect = {
  id: true, congress: true, billType: true, billNumber: true, title: true, shortTitle: true,
  status: true, latestActionText: true, latestActionDate: true,
} as const
type BillLite = { id: string; congress: string; billType: string; billNumber: string; title: string; shortTitle: string | null; status: string; latestActionText: string | null; latestActionDate: Date | null }

export function toMoved(b: BillLite, coverage: DigestMovedBill['coverage'] = null): DigestMovedBill {
  return {
    code: formatBillCode(b.billType, b.billNumber),
    title: clip(b.shortTitle || b.title),
    stage: billStatusLabel(b.status).label,
    action: b.latestActionText,
    date: fmtDay(b.latestActionDate),
    url: `${BASE_URL}${billPath(b)}`,
    coverage,
  }
}

const rollKey = (r: { chamber: string | null; congress: string | null; session: number | null; rollNumber: number | null }) =>
  `${r.chamber}|${r.congress}|${r.session}|${r.rollNumber}`

export interface WeekContext {
  since: Date
  weekOf: string
  numbers: { billsMoved: number; rollCalls: number; enacted: number }
  becameLaw: DigestMovedBill[]
  closest: DigestCloseVote[]
  question: DigestQuestion | null
  constitution: { text: string; cite: string }
  votesFor: (members: DelegationMember[]) => DigestVoteLine[]
}

/** Everything that is the same for every recipient this week, plus a bulk vote lookup. */
export async function loadWeekContext(memberIds: string[], now = new Date()): Promise<WeekContext> {
  const since = new Date(now.getTime() - 7 * DAY)
  const sitting = String(congressForDate(now))

  const [billsMoved, enacted, rollGroups, candidates, voteRows] = await Promise.all([
    prisma.bill.count({ where: { latestActionDate: { gte: since } } }),
    prisma.bill.count({ where: { latestActionDate: { gte: since }, status: 'enacted' } }),
    prisma.congressVote.groupBy({
      by: ['billId', 'question', 'chamber', 'congress', 'session', 'rollNumber', 'position'],
      where: { votedAt: { gte: since }, ...ON_THE_BILL },
      _count: { _all: true },
    }),
    prisma.bill.findMany({
      where: { latestActionDate: { gte: since }, congress: sitting, NOT: CEREMONIAL_WHERE },
      orderBy: { latestActionDate: 'desc' },
      take: 150,
      select: { ...billSelect, summary: true },
    }),
    memberIds.length === 0 ? Promise.resolve([]) : prisma.congressVote.findMany({
      where: { bioguideId: { in: memberIds }, votedAt: { gte: since }, ...ON_THE_BILL },
      orderBy: { votedAt: 'desc' },
      select: {
        bioguideId: true, billId: true, position: true, votedAt: true, chamber: true,
        rollNumber: true, congress: true, session: true, question: true,
        bill: { select: { billType: true, billNumber: true, title: true, shortTitle: true, congress: true } },
      },
    }),
  ])

  // Whole-chamber Yea/Nay per roll call.
  const tallies = new Map<string, { yea: number; nay: number }>()
  const rollInfo = new Map<string, { billId: string; question: string | null; chamber: string | null }>()
  for (const g of rollGroups) {
    const k = rollKey(g)
    rollInfo.set(k, { billId: g.billId, question: g.question, chamber: g.chamber })
    const t = tallies.get(k) ?? { yea: 0, nay: 0 }
    const p = String(g.position).toLowerCase()
    if (p === 'yea' || p === 'yes' || p === 'aye') t.yea += g._count._all
    else if (p === 'nay' || p === 'no') t.nay += g._count._all
    tallies.set(k, t)
  }

  // Furthest along first, then most recent (the question is picked from these).
  const ranked = [...candidates].sort((a, b) =>
    statusRank(b.status) - statusRank(a.status) ||
    (b.latestActionDate?.getTime() ?? 0) - (a.latestActionDate?.getTime() ?? 0))

  const becameLaw = ranked.filter(b => b.status === 'enacted').slice(0, 6).map(b => toMoved(b))

  // Closest passage votes: smallest Yea–Nay margin, one per bill, top 4.
  // Ignore near-empty tallies (voice-vote artefacts, partial imports).
  const close = Array.from(tallies.entries())
    .filter(([, t]) => t.yea + t.nay >= 50)
    .map(([k, t]) => ({ k, ...t, ...rollInfo.get(k)! }))
    .sort((a, b) => Math.abs(a.yea - a.nay) - Math.abs(b.yea - b.nay))
  const seen = new Set<string>()
  const closeTop = close.filter(c => !seen.has(c.billId) && seen.add(c.billId)).slice(0, 4)
  const closeBills = closeTop.length === 0 ? [] : await prisma.bill.findMany({ where: { id: { in: closeTop.map(c => c.billId) } }, select: billSelect })
  const closeDates = new Map<string, Date | null>()
  if (closeTop.length) {
    const firsts = await prisma.congressVote.findMany({
      where: { OR: closeTop.map(c => { const [chamber, congress, session, rollNumber] = c.k.split('|'); return { chamber, congress, session: Number(session), rollNumber: Number(rollNumber) } }) },
      distinct: ['chamber', 'congress', 'session', 'rollNumber'],
      select: { chamber: true, congress: true, session: true, rollNumber: true, votedAt: true },
    })
    for (const f of firsts) closeDates.set(rollKey(f), f.votedAt)
  }
  const news = closeTop.length === 0 ? [] : await prisma.billNewsArticle.findMany({
    where: { billId: { in: closeTop.map(c => c.billId) }, publishedAt: { gte: new Date(now.getTime() - 14 * DAY) } },
    orderBy: { publishedAt: 'desc' },
    select: { billId: true, title: true, source: true, url: true },
  })
  const coverageFor = (id: string) => {
    const n = news.find(a => a.billId === id)
    return n ? { title: clip(n.title, 120), source: n.source, url: n.url } : null
  }
  const closest: DigestCloseVote[] = closeTop.flatMap(c => {
    const b = closeBills.find(x => x.id === c.billId)
    if (!b) return []
    return [{
      code: formatBillCode(b.billType, b.billNumber),
      title: clip(b.shortTitle || b.title),
      url: `${BASE_URL}${billPath(b)}`,
      chamber: c.chamber ?? '',
      what: passageAction(c.question),
      date: fmtDay(closeDates.get(c.k) ?? null),
      yea: c.yea, nay: c.nay,
      coverage: coverageFor(b.id),
    }]
  })

  // The question: the furthest-along bill this week with an official CRS summary.
  const q = ranked.find(b => b.summary && b.summary.trim().length > 40)
  let question: DigestQuestion | null = null
  if (q) {
    const agg = await prisma.billVoteAggregate.findUnique({ where: { billId: q.id }, select: { yesCount: true, noCount: true, totalVotes: true } })
    question = {
      code: formatBillCode(q.billType, q.billNumber),
      title: clip(q.shortTitle || q.title),
      summary: plainSummary(q.summary!),
      url: `${BASE_URL}${billPath(q)}#vote`,
      tally: agg && agg.totalVotes >= MIN_PUBLIC_TALLY ? { yes: agg.yesCount, no: agg.noCount } : null,
    }
  }

  const rows = voteRows as (VoteRow & { bill: (VoteRow['bill'] & { congress: string }) | null })[]
  const byMember = pickLatestVotes(memberIds, rows, 8)
  const billKey = new Map(rows.filter(r => r.bill).map(r => [r.billId, r.bill!]))
  const rowFor = new Map(rows.map(r => [`${r.bioguideId}|${r.billId}|${r.votedAt?.toISOString()}`, r]))

  function votesFor(members: DelegationMember[]): DigestVoteLine[] {
    const lines: (DigestVoteLine & { at: string })[] = []
    for (const m of members) {
      for (const v of byMember[m.bioguideId] ?? []) {
        const key = billKey.get(v.billId)
        const raw = rowFor.get(`${m.bioguideId}|${v.billId}|${v.votedAt}`)
        lines.push({
          member: `${m.chamber === 'Senate' ? 'Sen.' : 'Rep.'} ${m.fullName} (${m.party})`,
          sentence: voteSentence(v.position, v.question),
          code: v.code,
          title: clip(v.title),
          url: key ? `${BASE_URL}${billPath(key)}` : `${BASE_URL}/bills/${v.billId}`,
          date: v.votedAt ? fmtDay(new Date(v.votedAt)) : null,
          sourceUrl: v.sourceUrl,
          tally: raw ? tallies.get(rollKey(raw)) ?? null : null,
          at: v.votedAt ?? '',
        })
      }
    }
    // Both senators casting the same vote on the same roll call → one row.
    const merged = new Map<string, (DigestVoteLine & { at: string })>()
    for (const l of lines) {
      const k = `${l.code}|${l.sentence}|${l.at}`
      const prev = merged.get(k)
      if (prev) prev.member = `${prev.member} and ${l.member}`
      else merged.set(k, { ...l })
    }
    // Newest first; cap so the email stays well under Gmail's 102KB clip.
    return Array.from(merged.values()).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10).map(({ at: _at, ...l }) => l)
  }

  // The Monday the email goes out (or today if already Monday).
  const weekOf = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

  return {
    since, weekOf,
    numbers: { billsMoved, rollCalls: tallies.size, enacted },
    becameLaw, closest, question,
    constitution: constitutionLineFor(now),
    votesFor,
  }
}

export async function followedMovedBills(billIds: string[]): Promise<Map<string, BillLite>> {
  if (billIds.length === 0) return new Map()
  const rows = await prisma.bill.findMany({ where: { id: { in: billIds } }, select: billSelect })
  return new Map(rows.map(r => [r.id, r]))
}
