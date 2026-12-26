import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ON_THE_BILL, latestPerMemberBill } from '@/lib/data/voteKinds'
import { billHref } from '@/lib/data/billSlug'
import { publishableSplits } from '@/lib/data/votePrivacy'
import { nameToAbbr } from '@/lib/utils/state-codes'
import { bioguideParam } from '@/lib/utils/params'

interface BillAlignment {
  billId: string
  href: string
  billType: string
  billNumber: string
  billTitle: string
  memberPosition: string
  stateBreakdown: { yes: number; no: number; abstain: number; total: number }
  stateMajority: 'yes' | 'no' | 'tied'
  aligned: boolean | null   // null when state had no recorded preference
}

/**
 * Compare a member's roll-call votes against the prevailing sentiment of
 * citizens in their own state on this platform.
 *
 * For each bill where (a) the rep cast yea/nay and (b) enough citizens in
 * the rep's state voted to publish a split (MIN_GROUP), we check whether the rep's
 * position matched the state's majority position. Abstentions on both
 * sides are excluded from the alignment calculation.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ bioguideId: string }> }
) {
  // Public: only per-state vote totals leave this route, never identities.
  const bioguideId = bioguideParam((await params).bioguideId)

  const rep = bioguideId && await prisma.representative.findUnique({
    where: { bioguideId },
    select: { state: true, fullName: true },
  })
  if (!rep) return NextResponse.json({ error: 'Representative not found' }, { status: 404 })
  // Members are stored under the full state name, people under the code.
  // Comparing the two directly never matched, so this card was always empty.
  const stateCode = nameToAbbr(rep.state) ?? rep.state

  // The rep's yea/nay votes on bills themselves (not cloture/recommit), latest
  // per bill — citizens here vote on the bill, so that's the only fair match.
  const memberVotes = latestPerMemberBill(await prisma.congressVote.findMany({
    where: { bioguideId, position: { in: ['yea', 'nay'] }, ...ON_THE_BILL },
    orderBy: { votedAt: 'desc' },
    take: 200,
    select: { bioguideId: true, billId: true, position: true, votedAt: true },
  }))

  if (memberVotes.length === 0) {
    return NextResponse.json({
      stateCode,
      alignmentPct: null,
      matchedBills: 0,
      totalBills: 0,
      details: [],
    })
  }

  const billIds = Array.from(new Set(memberVotes.map(v => v.billId)))

  // Citizen votes from rep's state on those same bills
  const citizenVotes = await prisma.vote.findMany({
    where: {
      billId: { in: billIds },
      user: { state: stateCode },
    },
    select: { billId: true, position: true },
  })

  // Citizen votes by bill, only where enough people voted to publish a split
  const { splits: stateMap } = publishableSplits(citizenVotes, v => v.billId, v => v.position)

  // Bill metadata for the details list
  const bills = await prisma.bill.findMany({
    where: { id: { in: billIds } },
    select: { id: true, congress: true, billType: true, billNumber: true, title: true, shortTitle: true },
  })
  const billMap = new Map(bills.map(b => [b.id, b]))

  const details: BillAlignment[] = []
  let matched = 0, total = 0

  for (const mv of memberVotes) {
    const bill = billMap.get(mv.billId)
    const breakdown = stateMap.get(mv.billId)
    if (!bill || !breakdown) continue

    // Only count bills where the state had a clear yes/no preference
    if (breakdown.yes === 0 && breakdown.no === 0) continue

    let majority: 'yes' | 'no' | 'tied'
    if (breakdown.yes > breakdown.no) majority = 'yes'
    else if (breakdown.no > breakdown.yes) majority = 'no'
    else majority = 'tied'

    let aligned: boolean | null = null
    if (majority !== 'tied') {
      // Normalize: yea ↔ yes, nay ↔ no
      const memberYes = mv.position === 'yea'
      aligned = memberYes ? majority === 'yes' : majority === 'no'
      total++
      if (aligned) matched++
    }

    details.push({
      billId: bill.id,
      href: billHref(bill),
      billType: bill.billType,
      billNumber: bill.billNumber,
      billTitle: bill.shortTitle || bill.title,
      memberPosition: mv.position,
      stateBreakdown: breakdown,
      stateMajority: majority,
      aligned,
    })
  }

  return NextResponse.json({
    stateCode,
    alignmentPct: total > 0 ? Math.round((matched / total) * 100) : null,
    matchedBills: matched,
    totalBills: total,
    details: details.slice(0, 20),
  })
}
