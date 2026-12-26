import { NextRequest, NextResponse } from 'next/server'
import { unstable_cache } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { AIService } from '@/lib/services/aiService'
import { abbrToName } from '@/lib/utils/state-codes'
import { LIMITS, takeShared } from '@/lib/rate-limit'
import { MIN_GROUP } from '@/lib/data/votePrivacy'

const VALID_STATES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA',
  'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
  'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT',
  'VA','WA','WV','WI','WY',
])

interface Digest { summary: string; generatedAt: string; empty?: true }

/**
 * AI-generated digest of what citizens in this state are paying attention to.
 *
 * Public, and each one is a paid call, so the result is kept a day in the
 * shared cache. (It was kept in each server instance's memory, so every new
 * instance paid again.) Failures throw, which keeps them out of the cache;
 * the daily limits cap what retries can cost.
 */
const digestFor = unstable_cache(buildDigest, ['state-digest-v1'], { revalidate: 24 * 3600 })

async function buildDigest(code: string): Promise<Digest> {
  const stateName = abbrToName(code) ?? code

  // CongressVote stores bioguideId as a plain column (no Prisma relation back to
  // Representative), so we resolve in two steps: pull the state's reps first,
  // then look up votes whose bioguideId is in that set.
  const stateReps = await prisma.representative.findMany({
    where: { state: stateName, currentTerm: true },
    select: { bioguideId: true, fullName: true, party: true },
  })
  const repByBioguide = new Map(stateReps.map(r => [r.bioguideId, r]))
  const stateBioguides = stateReps.map(r => r.bioguideId)

  // What a handful of people voted on isn't a trend, and describing it would
  // say what those few did (lib/data/votePrivacy.ts).
  const voters = await prisma.user.count({ where: { state: code, votes: { some: {} } } })
  const enoughVoters = voters >= MIN_GROUP

  const [topPolicyAreaRaw, topBillsRaw, recentRepVotesRaw] = await Promise.all([
    // Top policy areas by citizen-vote count
    enoughVoters
      ? prisma.vote.findMany({
          where: { user: { state: code } },
          select: { bill: { select: { policyArea: true } } },
          take: 500,
        })
      : Promise.resolve([]),
    // Top 5 bills by citizen-vote count in this state
    enoughVoters
      ? prisma.vote.groupBy({
          by: ['billId'],
          where: { user: { state: code } },
          _count: { billId: true },
          having: { billId: { _count: { gte: MIN_GROUP } } },
          orderBy: { _count: { billId: 'desc' } },
          take: 5,
        })
      : Promise.resolve([]),
    // Recent congressional votes by anyone in this state's delegation
    stateBioguides.length > 0
      ? prisma.congressVote.findMany({
          // Votes on bills themselves only (lib/data/voteKinds.ts).
          where: { bioguideId: { in: stateBioguides }, kind: 'passage' },
          orderBy: { votedAt: 'desc' },
          take: 10,
          select: {
            position: true,
            bioguideId: true,
            bill: { select: { billType: true, billNumber: true } },
          },
        })
      : Promise.resolve([]),
  ])

  // Aggregate top policy areas
  const counts: Record<string, number> = {}
  for (const v of topPolicyAreaRaw) {
    const area = v.bill?.policyArea
    if (area) counts[area] = (counts[area] || 0) + 1
  }
  const topPolicyAreas = Object.entries(counts)
    .map(([area, count]) => ({ area, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)

  // Hydrate top bills
  const topBills = topBillsRaw.length === 0 ? [] : await prisma.bill.findMany({
    where: { id: { in: topBillsRaw.map(b => b.billId) } },
    select: { title: true, shortTitle: true, status: true, policyArea: true },
  })

  // Format rep activity into a short prompt line
  const repActivitySummary = recentRepVotesRaw
    .filter(v => v.bill && repByBioguide.has(v.bioguideId))
    .slice(0, 5)
    .map(v => {
      const rep = repByBioguide.get(v.bioguideId)!
      return `${rep.fullName} (${rep.party}) voted ${v.position} on ${v.bill.billType} ${v.bill.billNumber}`
    })
    .join('; ')

  // If there's truly nothing to write about, return a static no-data message
  if (topBills.length === 0 && topPolicyAreas.length === 0 && !repActivitySummary) {
    return {
      summary: `No citizen activity recorded yet in ${stateName}. Once people in the state vote on bills and discussions get going, a digest of trends will appear here.`,
      generatedAt: new Date().toISOString(),
      empty: true,
    }
  }

  if (!(await takeShared(LIMITS.aiStateDigest)) || !(await takeShared(LIMITS.aiAll))) {
    throw new Error('Daily AI limit reached')
  }
  const summary = await AIService.generateStateDigest({
    stateCode: code,
    stateName,
    topPolicyAreas,
    topBills,
    repActivitySummary,
  })
  if (!summary.trim()) throw new Error('Empty digest')
  return { summary: summary.trim(), generatedAt: new Date().toISOString() }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const code = (await params).code.toUpperCase()
  if (!VALID_STATES.has(code)) {
    return NextResponse.json({ error: 'Invalid state code' }, { status: 400 })
  }
  // The page shows this text to visitors, so the cause goes to the log only.
  const unavailable = () => NextResponse.json({ error: 'This digest isn’t available right now.' }, { status: 503 })
  if (!process.env.ANTHROPIC_API_KEY) return unavailable()

  try {
    return NextResponse.json(await digestFor(code))
  } catch (e) {
    console.error('State digest generation failed:', e)
    return unavailable()
  }
}
