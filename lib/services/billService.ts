import prisma from '@/lib/prisma'
import { CongressAPI } from '@/lib/api/congress'
import { normalizeBillStatus, maxStatus, statusesForStage, congressForDate, LIVE_STAGES } from '@/lib/bill-status'
import { STATE_IMPACT_HIGH } from '@/lib/data/state-impact-weights'
import { billWhere } from '@/lib/data/billSlug'
import { refreshBillPagesById } from '@/lib/data/refreshBillPages'
import { CEREMONIAL_WHERE } from '@/lib/data/ceremonial'
import { MIN_GROUP } from '@/lib/data/votePrivacy'

function parseSubjects(subjects: any): string[] {
  if (!subjects) return []
  if (Array.isArray(subjects)) return subjects.map((s: any) => s.name || s).filter(Boolean)
  if (subjects.subject && Array.isArray(subjects.subject)) return subjects.subject.map((s: any) => s.name || s).filter(Boolean)
  if (subjects.legislativeSubjects && Array.isArray(subjects.legislativeSubjects)) return subjects.legislativeSubjects.map((s: any) => s.name || s).filter(Boolean)
  if (typeof subjects === 'string') return [subjects]
  return []
}

function safeDate(value: any): Date | null {
  if (!value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

function parseSponsorList(data: any): any[] {
  if (!data) return []
  if (Array.isArray(data)) return data
  return []
}


// Must return the SAME capitalization sync-bills writes ("House"/"Senate").
// This previously returned lowercase, so two writers filled one column with two
// conventions — and consumers comparing `=== 'House'` silently took the wrong
// branch (a lowercase 'house' bill was told the Senate Majority Leader
// schedules its floor vote).
function normalizeOriginChamber(details: any, billType: string): string {
  if (details.originChamber) {
    const chamber = String(details.originChamber).toLowerCase()
    if (chamber === 'senate') return 'Senate'
    if (chamber === 'house') return 'House'
  }
  return billType.toUpperCase().startsWith('S') ? 'Senate' : 'House'
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export class BillService {
  static async syncBills() {
    try {
      const bills = await CongressAPI.getRecentBills(congressForDate(), 50)
      if (!bills || !Array.isArray(bills) || bills.length === 0) {
        console.warn('No bills returned from Congress API')
        return { success: true, count: 0 }
      }

      let synced = 0
      let skipped = 0

      for (const billData of bills) {
        try {
          const congressStr = String(billData.congress)
          const billType = String(billData.type)
          const billNumber = String(billData.number)

          const details = await CongressAPI.getBillDetails(parseInt(congressStr), billType, billNumber)
          const introducedDate = safeDate(billData.introducedDate) || safeDate(details.introducedDate)
          const latestActionDate = safeDate(details.latestAction?.actionDate)

          if (!introducedDate) { skipped++; continue }

          const title = details.title || billData.title || `${billType} ${billNumber}`
          const originChamber = normalizeOriginChamber(details, billType)
          const status = normalizeBillStatus(details.latestAction?.text, details.laws, originChamber)
          // Never demote a stored status: a procedural latest action can read
          // like an earlier stage (see maxStatus).
          const stored = await prisma.bill.findUnique({
            where: { congress_billType_billNumber: { congress: congressStr, billType, billNumber } },
            select: { status: true },
          })

          await prisma.bill.upsert({
            where: { congress_billType_billNumber: { congress: congressStr, billType, billNumber } },
            create: {
              congress: congressStr, billType, billNumber, title,
              shortTitle: null, // see sync-bills: Congress.gov has no shortTitle field
              ...(details.summary?.text ? { summary: details.summary.text } : {}), // never erase a stored summary
              introducedDate, latestActionDate,
              latestActionText: details.latestAction?.text || null,
              status,
              originChamber,
              policyArea: details.policyArea?.name || null,
              subjects: parseSubjects(details.subjects),
              sponsors: parseSponsorList(details.sponsors),
              cosponsors: parseSponsorList(details.cosponsors),
            },
            update: {
              title, // shortTitle untouched: it holds hand-set popular names (see sync-bills)
              ...(details.summary?.text ? { summary: details.summary.text } : {}), // never erase a stored summary
              latestActionDate, latestActionText: details.latestAction?.text || null,
              status: maxStatus(stored?.status, status), policyArea: details.policyArea?.name || null,
              subjects: parseSubjects(details.subjects),
              sponsors: parseSponsorList(details.sponsors),
              cosponsors: parseSponsorList(details.cosponsors),
            }
          })
          synced++
          if (synced % 10 === 0) await delay(500)
        } catch (billError) {
          console.error(`Error syncing bill:`, billError)
          skipped++; continue
        }
      }
      console.log(`Sync: ${synced} synced, ${skipped} skipped`)
      return { success: true, count: synced, skipped }
    } catch (error) {
      console.error('Bill sync error:', error)
      throw error
    }
  }

  static async fetchAndSaveBillText(billId: string): Promise<string | null> {
    const bill = await prisma.bill.findUnique({ where: { id: billId } })
    if (!bill) return null
    if (bill.fullText) return bill.fullText

    const text = await CongressAPI.fetchBillTextContent(
      parseInt(bill.congress), bill.billType, bill.billNumber
    )
    if (text) {
      await prisma.bill.update({ where: { id: billId }, data: { fullText: text } })
    }
    return text
  }

  static async getBills(filters?: {
    policyArea?: string
    status?: string
    stage?: string        // coarse grouping: pending | passed | law | failed
    search?: string
    year?: string
    limit?: number
    offset?: number
    // State / user-aware filters
    affectsState?: string       // 2-letter code — bills at/above STATE_IMPACT_HIGH for that state
    votedInState?: string       // 2-letter code — only bills with at least one citizen vote from this state
    votedByUserId?: string      // internal User.id — only bills this user has voted on
    notVotedByUserId?: string   // internal User.id — only bills this user has NOT voted on
    sort?: 'most_voted' | 'recent_action' | 'most_lobbied'
    recentAction?: boolean      // only bills with latestActionDate in the last 7 days
    includeCeremonial?: boolean // keep commemorative resolutions in a non-search list
  }) {
    const where: any = {}

    if (filters?.policyArea) where.policyArea = filters.policyArea
    if (filters?.status) where.status = filters.status

    // Coarse legislative stage. An explicit status filter is more specific, so
    // it wins if both are present.
    const stageStatuses = statusesForStage(filters?.stage)
    if (stageStatuses && !filters?.status) where.status = { in: stageStatuses }
    // "Not yet passed" / "Passed a chamber" mean still alive: bills from an
    // ended Congress are dead whatever stage they reached, so they go to their
    // own "Expired" tab. (Congress is stored as a 3-digit string.)
    const sitting = String(congressForDate())
    if (filters?.stage && LIVE_STAGES.has(filters.stage)) where.congress = { gte: sitting }
    if (filters?.stage === 'expired' && !filters?.status) {
      where.congress = { lt: sitting }
      where.status = { notIn: ['enacted', 'failed'] }
    }

    // Year filter
    if (filters?.year && /^(19|20)\d{2}$/.test(filters.year)) {
      const y = Number(filters.year)
      where.introducedDate = {
        gte: new Date(`${y}-01-01T00:00:00Z`),
        lt: new Date(`${y + 1}-01-01T00:00:00Z`),
      }
    }

    const search = filters?.search?.trim().slice(0, 200)
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { shortTitle: { contains: search, mode: 'insensitive' } }, // popular names
        { summary: { contains: search, mode: 'insensitive' } },
      ]
    }

    // "Affects my state" — JSON-path filter on stateImpacts[<code>].score.
    // Threshold is shared with the badge so the list and the badge can never
    // disagree about which bills qualify.
    if (filters?.affectsState) {
      where.stateImpacts = {
        path: [filters.affectsState, 'score'],
        gte: STATE_IMPACT_HIGH,
      }
    }

    // "Voted by me" / "Not voted by me" are mutually exclusive and take
    // precedence over the by-state filter when both are set on the votes
    // relation (Prisma `some`/`none` cannot be combined on the same relation).
    if (filters?.notVotedByUserId) {
      where.votes = { none: { userId: filters.notVotedByUserId } }
    } else if (filters?.votedByUserId) {
      where.votes = { some: { userId: filters.votedByUserId } }
    } else if (filters?.votedInState) {
      // With only a few voters in the state, this list would be those people's
      // voting history (lib/data/votePrivacy.ts), so it stays empty until then.
      const inState = { user: { state: filters.votedInState } }
      const voters = await prisma.vote.groupBy({ by: ['userId'], where: inState, orderBy: { userId: 'asc' }, take: MIN_GROUP })
      if (voters.length >= MIN_GROUP) where.votes = { some: inState }
      else where.id = { in: [] }
    }

    if (filters?.recentAction) {
      where.latestActionDate = { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
    }

    if (filters?.sort === 'most_lobbied') {
      where.lobbyingFirmCount = { gt: 0 }
    }

    // Ceremonial resolutions (awareness months, honors) left the top of the
    // list unreadable. Out of browse views by default; a search always finds
    // them, and the page links to a view that includes them.
    const hideCeremonial = !filters?.search && !filters?.includeCeremonial
    const baseWhere = { ...where }
    if (hideCeremonial) where.NOT = CEREMONIAL_WHERE

    let orderBy: any = { introducedDate: 'desc' }
    if (filters?.sort === 'most_voted') orderBy = { votes: { _count: 'desc' } }
    else if (filters?.sort === 'recent_action') orderBy = { latestActionDate: 'desc' }
    else if (filters?.sort === 'most_lobbied') orderBy = { lobbyingFirmCount: 'desc' }

    const [bills, total, ceremonialHidden] = await Promise.all([
      prisma.bill.findMany({
        where,
        take: filters?.limit || 20,
        skip: Math.max(filters?.offset || 0, 0),
        orderBy,
        // Full texts can be megabytes each, and no list shows them.
        omit: { fullText: true },
        include: { _count: { select: { votes: true } } }
      }),
      prisma.bill.count({ where }),
      hideCeremonial
        ? prisma.bill.count({ where: { AND: [baseWhere, CEREMONIAL_WHERE] } })
        : Promise.resolve(0),
    ])
    return { bills, total, ceremonialHidden }
  }

  /**
   * Distinct list of policy areas in the DB, for filter dropdowns.
   */
  static async getPolicyAreas(): Promise<string[]> {
    // groupBy runs in the database. Prisma's `distinct` reads every row into
    // the server first, and this runs on each view of /bills.
    const rows = await prisma.bill.groupBy({
      by: ['policyArea'],
      where: { policyArea: { not: null } },
      orderBy: { policyArea: 'asc' },
    })
    return rows.map(r => r.policyArea!).filter(Boolean)
  }

  /** A bill by its /bills/[id] URL segment: a readable slug ("119-hr-5304") or an old cuid. */
  static async getBillByParam(param: string) {
    return await prisma.bill.findUnique({
      where: billWhere(param),
      // The bill page loads the full text on click (/api/bills/[id]/text);
      // some texts are megabytes, read here on every render for nothing.
      omit: { fullText: true },
      include: {
        prosCons: true,
        impacts: true,
        _count: { select: { votes: true } }
      }
    })
  }

  static async getBillById(id: string) {
    // No `votes` include: it loaded every public voter's name and Clerk id with
    // their position, which nothing rendered — and /api/bills/[id] returned
    // it to any signed-in caller. Counts come from _count and the aggregate.
    return await prisma.bill.findUnique({
      where: { id },
      include: {
        prosCons: true,
        impacts: true,
        _count: { select: { votes: true } }
      }
    })
  }

  static async getBillVoteStats(billId: string) {
    const aggregate = await prisma.billVoteAggregate.findUnique({ where: { billId } })
    if (!aggregate) return { yesCount: 0, noCount: 0, abstainCount: 0, totalVotes: 0 }
    return aggregate
  }

  static async updateVoteAggregate(billId: string) {
    // One recount per bill at a time. Without the lock, two votes at once could
    // both count, then save in the wrong order and leave the older total.
    // The lock has to come before the count, as its own statement: each
    // statement sees what was committed when it started.
    const stats = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`votes:${billId}`}, 0))`
      const votes = await tx.vote.groupBy({ by: ['position'], where: { billId }, _count: true })
      const s = { yesCount: 0, noCount: 0, abstainCount: 0, totalVotes: 0 }
      votes.forEach(v => {
        const count = typeof v._count === 'number' ? v._count : (v._count as any)?._all || 0
        if (v.position === 'yes') s.yesCount = count
        if (v.position === 'no') s.noCount = count
        if (v.position === 'abstain') s.abstainCount = count
        s.totalVotes += count
      })
      await tx.billVoteAggregate.upsert({
        where: { billId },
        create: { billId, ...s, lastVoteAt: new Date() },
        update: { ...s, lastVoteAt: new Date() }
      })
      return s
    }, { maxWait: 10_000, timeout: 15_000 }) // room to queue when a bill is busy
    // The cached public page shows these counts.
    await refreshBillPagesById([billId])
    return stats
  }
}
