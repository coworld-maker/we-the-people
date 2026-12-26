import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publishableSplits } from '@/lib/data/votePrivacy'

/**
 * Citizen votes on a bill, grouped by the voter's home state.
 * Returns { byState: { CA: {yes, no, abstain, total}, ... }, totalVotes, statesWithVotes }
 *
 * Public, so only states where enough people voted are included
 * (lib/data/votePrivacy.ts); both totals count those states only.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  // Pull all votes on this bill that have a state attached via the user
  const votes = await prisma.vote.findMany({
    where: { billId: id, user: { state: { not: null } } },
    select: { position: true, user: { select: { state: true } } },
  })

  const { splits } = publishableSplits(votes, v => v.user?.state, v => v.position)
  return NextResponse.json({
    byState: Object.fromEntries(splits),
    totalVotes: [...splits.values()].reduce((n, s) => n + s.total, 0),
    statesWithVotes: splits.size,
  })
}
