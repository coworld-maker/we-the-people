import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { congressForDate } from '@/lib/bill-status'
import { intParam } from '@/lib/utils/params'

export async function GET(req: NextRequest) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const raw = req.nextUrl.searchParams.get('areas') ?? ''
  const areas = raw.split(',').map(s => s.trim()).filter(Boolean).slice(0, 40)
  const limit = intParam(req.nextUrl.searchParams.get('limit'), { def: 6, max: 20 })

  if (areas.length === 0) return NextResponse.json({ bills: [] })

  const bills = await prisma.bill.findMany({
    // Recommendations are for bills that can still move: the sitting Congress only.
    where: { policyArea: { in: areas }, congress: { gte: String(congressForDate()) } },
    orderBy: [{ latestActionDate: 'desc' }],
    take: limit,
    select: {
      id: true, congress: true, title: true, shortTitle: true,
      billType: true, billNumber: true, status: true, policyArea: true,
      introducedDate: true, stateImpacts: true,
      _count: { select: { votes: true, discussions: true } },
    },
  })

  return NextResponse.json({ bills })
}
