import { auth } from '@clerk/nextjs/server'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { UserService } from '@/lib/services/userService'
import { ON_THE_BILL, latestPerMemberBill } from '@/lib/data/voteKinds'

import { ABBR_TO_NAME as ABBR_TO_STATE } from '@/lib/utils/state-codes'
import { billHref } from '@/lib/data/billSlug'

function normalizeRepPosition(pos: string): 'yea' | 'nay' | 'present' | 'not_voting' {
  const p = pos.toLowerCase()
  if (p === 'yea' || p === 'aye' || p === 'yes') return 'yea'
  if (p === 'nay' || p === 'no') return 'nay'
  if (p === 'present') return 'present'
  return 'not_voting'
}

function isMatch(userPosition: string, repPosition: string): boolean {
  const rep = normalizeRepPosition(repPosition)
  return (userPosition === 'yes' && rep === 'yea') || (userPosition === 'no' && rep === 'nay')
}

export async function GET(request: NextRequest) {
  // Public: reps' records show signed out; the you-vs-rep comparison is only
  // filled in when there's a signed-in user with votes.
  const { userId: clerkUserId } = await auth()
  const user = clerkUserId ? await UserService.getCurrentUser() : null

  const stateAbbr = request.nextUrl.searchParams.get('state')?.toUpperCase()
  if (!stateAbbr) return NextResponse.json({ error: 'state is required' }, { status: 400 })

  const fullStateName = ABBR_TO_STATE[stateAbbr]
  if (!fullStateName) return NextResponse.json({ error: 'Invalid state' }, { status: 400 })

  // Get user's votes with bill info
  const userVotes = user
    ? await prisma.vote.findMany({
        where: { userId: user.id },
        include: {
          bill: {
            select: { id: true, title: true, shortTitle: true, billType: true, billNumber: true },
          },
        },
      })
    : []

  // NOTE: deliberately no early return when the user hasn't voted. The rep's
  // own voting record doesn't depend on the user having one, and bailing here
  // left the page showing nothing at all.

  const votedBillIds = userVotes.map(v => v.billId)
  const userVoteMap = new Map(userVotes.map(v => [v.billId, v]))

  // Get reps for this state from our DB
  const reps = await prisma.representative.findMany({
    where: { state: fullStateName, currentTerm: true },
    orderBy: [{ chamber: 'desc' }, { lastName: 'asc' }],
  })

  if (reps.length === 0) {
    return NextResponse.json({ reps: [], userVoteCount: userVotes.length })
  }

  const repBioguideIds = reps.map(r => r.bioguideId)

  // Fetch CongressVotes for these reps on bills the user voted on — no relations, join in memory
  // Only roll calls that decided the bill itself — a cloture or recommit vote
  // is not a position on the bill — and each member's latest such vote per bill.
  const congressVotes = latestPerMemberBill(await prisma.congressVote.findMany({
    where: {
      bioguideId: { in: repBioguideIds },
      billId: { in: votedBillIds },
      ...ON_THE_BILL,
    },
  }))

  // Each rep's most recent roll calls, independent of what the user voted on.
  // The comparison above only covers bills the user has voted on, so without
  // this the card reads "No overlapping votes yet" and shows nothing — even
  // though we hold the member's full recorded history.
  const recentVotes = await prisma.congressVote.findMany({
    where: { bioguideId: { in: repBioguideIds }, votedAt: { not: null }, ...ON_THE_BILL },
    orderBy: { votedAt: 'desc' },
    take: repBioguideIds.length * 12,
    include: {
      bill: { select: { id: true, congress: true, title: true, shortTitle: true, billType: true, billNumber: true } },
    },
  })
  const recentByRep = new Map<string, typeof recentVotes>()
  for (const rv of recentVotes) {
    const list = recentByRep.get(rv.bioguideId) ?? []
    if (list.length < 5) list.push(rv)
    recentByRep.set(rv.bioguideId, list)
  }

  // Group congress votes by bioguideId
  const cvByRep = new Map<string, typeof congressVotes>()
  for (const cv of congressVotes) {
    const existing = cvByRep.get(cv.bioguideId) ?? []
    existing.push(cv)
    cvByRep.set(cv.bioguideId, existing)
  }

  // Build result per rep
  const result = reps.map(rep => {
    const repVotes = cvByRep.get(rep.bioguideId) ?? []

    const comparisons = repVotes.map(cv => {
      const uv = userVoteMap.get(cv.billId)!
      return {
        billId: cv.billId,
        billType: uv.bill.billType,
        billNumber: uv.bill.billNumber,
        billTitle: uv.bill.shortTitle || uv.bill.title,
        userPosition: uv.position,
        repPosition: cv.position,
        match: isMatch(uv.position, cv.position),
        votedAt: cv.votedAt?.toISOString() ?? null,
      }
    })

    const overlappingVotes = comparisons.length
    const matches = comparisons.filter(c => c.match).length
    const alignment = overlappingVotes > 0 ? Math.round((matches / overlappingVotes) * 100) : null

    return {
      bioguideId: rep.bioguideId,
      name: rep.fullName,
      party: rep.party,
      chamber: rep.chamber,
      district: rep.district ?? null,
      alignment,
      overlappingVotes,
      comparisons: comparisons.sort((a, b) => (b.votedAt ?? '').localeCompare(a.votedAt ?? '')),
      recentVotes: (recentByRep.get(rep.bioguideId) ?? []).map(rv => ({
        billId: rv.billId,
        href: billHref(rv.bill),
        billType: rv.bill.billType,
        billNumber: rv.bill.billNumber,
        billTitle: rv.bill.shortTitle || rv.bill.title,
        position: rv.position,
        votedAt: rv.votedAt?.toISOString() ?? null,
      })),
    }
  })

  return NextResponse.json({ reps: result, userVoteCount: userVotes.length })
}
