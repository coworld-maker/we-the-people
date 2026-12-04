/**
 * Data for the weekly digest (lib/digest/template.ts). The shared part is
 * loaded once per send; the personal part (each member's votes) is cut from
 * data loaded in bulk. All wording goes through lib/digest/plainLanguage.ts.
 */
import prisma from '@/lib/prisma'
import { ON_THE_BILL } from '@/lib/data/voteKinds'
import { pickLatestVotes, formatBillCode, type VoteRow } from '@/lib/data/repVotes'
import { billPath } from '@/lib/data/billSlug'
import { CEREMONIAL_WHERE } from '@/lib/data/ceremonial'
import { congressForDate, statusRank } from '@/lib/bill-status'
import { abbrToName } from '@/lib/utils/state-codes'
import type { DelegationMember } from '@/lib/data/delegation'
import { MIN_PUBLIC_TALLY, plainSummary, clip, type DigestMovedBill, type DigestQuestion, type DigestMember, type DigestCloseVote } from '@/lib/digest/template'
import { plainTitle, plainReference, plainAction, plainRole, plainStage, firstSentence } from '@/lib/digest/plainLanguage'

export const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'
const DAY = 24 * 3600_000
const VOTES_SHOWN = 5

export const fmtDay = (d: Date | null) => d
  ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null

const billSelect = {
  id: true, congress: true, billType: true, billNumber: true, title: true, shortTitle: true,
  status: true, latestActionText: true, latestActionDate: true,
} as const
type BillLite = { id: string; congress: string; billType: string; billNumber: string; title: string; shortTitle: string | null; status: string; latestActionText: string | null; latestActionDate: Date | null }

/** The TL;DR line of the site's AI analysis ("TL;DR: Creates a task force …"), or null. */
export function aiTldr(aiSummary: string | null | undefined): string | null {
  const m = /^TL;DR:\s*(.+?)\s*(?:\n|$)/.exec(aiSummary ?? '')
  const s = m?.[1]?.trim()
  return s && s.length >= 15 && s.length <= 240 ? s : null
}

/**
 * One plain sentence about the bill. The official CRS summary wins; without
 * one (most bills — CRS lags weeks), the AI analysis's TL;DR, flagged so the
 * email labels it.
 */
export function explainFrom(summary: string | null | undefined, aiSummary?: string | null): { text: string; ai: boolean } | null {
  const crs = summary && summary.trim().length > 40 ? firstSentence(plainSummary(summary, 600)) : null
  if (crs) return { text: crs, ai: false }
  const ai = aiTldr(aiSummary)
  return ai ? { text: ai, ai: true } : null
}

export function toMoved(b: BillLite): DigestMovedBill {
  return {
    code: formatBillCode(b.billType, b.billNumber),
    title: plainTitle(b.title, b.shortTitle),
    stage: plainStage(b.status),
    action: b.latestActionText,
    date: fmtDay(b.latestActionDate),
    url: `${BASE_URL}${billPath(b)}`,
  }
}

const rollKey = (r: { chamber: string | null; congress: string | null; session: number | null; rollNumber: number | null }) =>
  `${r.chamber}|${r.congress}|${r.session}|${r.rollNumber}`

export interface WeekContext {
  since: Date
  weekOf: string
  numbers: { billsMoved: number; rollCalls: number; enacted: number }
  closest: DigestCloseVote[]
  question: DigestQuestion | null
  membersFor: (members: DelegationMember[], state: string, district: string | null) => DigestMember[]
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
      select: { ...billSelect, summary: true, aiSummary: true },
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

  // Whole-chamber Yes/No per roll call, and which bill/question it was.
  const tallies = new Map<string, { yes: number; no: number }>()
  const rollInfo = new Map<string, { billId: string; question: string | null; chamber: string | null }>()
  for (const g of rollGroups) {
    const k = rollKey(g)
    rollInfo.set(k, { billId: g.billId, question: g.question, chamber: g.chamber })
    const t = tallies.get(k) ?? { yes: 0, no: 0 }
    const p = String(g.position).toLowerCase()
    if (p === 'yea' || p === 'yes' || p === 'aye') t.yes += g._count._all
    else if (p === 'nay' || p === 'no') t.no += g._count._all
    tallies.set(k, t)
  }

  // Closest passage votes: smallest Yes–No margin, one per bill, top 3.
  // Ignore near-empty tallies (partial imports).
  const seen = new Set<string>()
  const closeTop = Array.from(tallies.entries())
    .filter(([, t]) => t.yes + t.no >= 50)
    .map(([k, t]) => ({ k, ...t, ...rollInfo.get(k)! }))
    .sort((a, b) => Math.abs(a.yes - a.no) - Math.abs(b.yes - b.no))
    .filter(c => !seen.has(c.billId) && seen.add(c.billId))
    .slice(0, 3)

  // Bill details (title, type, CRS summary) for every bill the email mentions.
  const rows: VoteRow[] = voteRows
  const byMember = pickLatestVotes(memberIds, rows, 50)
  const mentioned = new Set<string>([...closeTop.map(c => c.billId), ...Object.values(byMember).flat().map(v => v.billId)])
  const details = mentioned.size === 0 ? [] : await prisma.bill.findMany({
    where: { id: { in: Array.from(mentioned) } },
    select: { ...billSelect, summary: true, aiSummary: true },
  })
  const bill = new Map(details.map(b => [b.id, b]))

  const [news, closeDatesRows] = await Promise.all([
    closeTop.length === 0 ? Promise.resolve([]) : prisma.billNewsArticle.findMany({
      where: { billId: { in: closeTop.map(c => c.billId) }, publishedAt: { gte: new Date(now.getTime() - 14 * DAY) } },
      orderBy: { publishedAt: 'desc' },
      select: { billId: true, title: true, source: true, url: true },
    }),
    closeTop.length === 0 ? Promise.resolve([]) : prisma.congressVote.findMany({
      where: { OR: closeTop.map(c => { const [chamber, congress, session, rollNumber] = c.k.split('|'); return { chamber, congress, session: Number(session), rollNumber: Number(rollNumber) } }) },
      distinct: ['chamber', 'congress', 'session', 'rollNumber'],
      select: { chamber: true, congress: true, session: true, rollNumber: true, votedAt: true },
    }),
  ])
  const closeDates = new Map(closeDatesRows.map(f => [rollKey(f), f.votedAt]))

  const closest: DigestCloseVote[] = closeTop.flatMap(c => {
    const b = bill.get(c.billId)
    if (!b) return []
    const n = news.find(a => a.billId === b.id)
    return [{
      code: formatBillCode(b.billType, b.billNumber),
      title: plainTitle(b.title, b.shortTitle),
      phrase: plainReference(b.title, b.shortTitle, b.billType),
      explain: explainFrom(b.summary, b.aiSummary),
      url: `${BASE_URL}${billPath(b)}`,
      chamber: c.chamber ?? '',
      action: plainAction(c.question),
      date: fmtDay(closeDates.get(c.k) ?? null),
      yes: c.yes, no: c.no,
      coverage: n ? { title: clip(n.title, 120), source: n.source, url: n.url } : null,
    }]
  })

  // The question: the furthest-along bill this week with an official CRS summary.
  const ranked = [...candidates].sort((a, b) =>
    statusRank(b.status) - statusRank(a.status) ||
    (b.latestActionDate?.getTime() ?? 0) - (a.latestActionDate?.getTime() ?? 0))
  const q = ranked.find(b => b.summary && b.summary.trim().length > 40)
  let question: DigestQuestion | null = null
  if (q) {
    const agg = await prisma.billVoteAggregate.findUnique({ where: { billId: q.id }, select: { yesCount: true, noCount: true, totalVotes: true } })
    question = {
      code: formatBillCode(q.billType, q.billNumber),
      phrase: plainReference(q.title, q.shortTitle, q.billType),
      summary: plainSummary(q.summary!),
      url: `${BASE_URL}${billPath(q)}#vote`,
      tally: agg && agg.totalVotes >= MIN_PUBLIC_TALLY ? { yes: agg.yesCount, no: agg.noCount } : null,
    }
  }

  const CHOICE: Record<string, string> = { yea: 'Yes', nay: 'No', present: 'Present', not_voting: "Didn't vote" }

  function membersFor(members: DelegationMember[], state: string, district: string | null): DigestMember[] {
    const stateName = abbrToName(state) ?? state
    return members.map(m => {
      const all = byMember[m.bioguideId] ?? []
      return {
        name: m.fullName,
        role: plainRole(m.chamber, m.party, stateName, m.chamber === 'House' ? district : null),
        photo: `${BASE_URL}/api/rep-photo/${m.bioguideId}`,
        moreVotes: Math.max(0, all.length - VOTES_SHOWN),
        recordUrl: `${BASE_URL}/scorecards/${m.bioguideId}`,
        votes: all.slice(0, VOTES_SHOWN).map(v => {
          const b = bill.get(v.billId)
          return {
            choice: (v.position && CHOICE[v.position]) || 'Not recorded',
            action: plainAction(v.question),
            title: b ? plainTitle(b.title, b.shortTitle) : v.title,
            explain: b ? explainFrom(b.summary, b.aiSummary) : null,
            code: v.code,
            url: `${BASE_URL}${v.href}`,
            date: v.votedAt ? fmtDay(new Date(v.votedAt)) : null,
            sourceUrl: v.sourceUrl,
          }
        }),
      }
    })
  }

  const weekOf = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return { since, weekOf, numbers: { billsMoved, rollCalls: tallies.size, enacted }, closest, question, membersFor }
}

export async function followedMovedBills(billIds: string[]): Promise<Map<string, BillLite>> {
  if (billIds.length === 0) return new Map()
  const rows = await prisma.bill.findMany({ where: { id: { in: billIds } }, select: billSelect })
  return new Map(rows.map(r => [r.id, r]))
}
