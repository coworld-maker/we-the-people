import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { billStage } from '@/lib/data/alerts'
import { UserService } from '@/lib/services/userService'
import prisma from '@/lib/prisma'

// GET /api/bills/follow?billId=xxx  → { following: boolean }
export async function GET(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const billId = searchParams.get('billId')
  if (!billId) return NextResponse.json({ error: 'billId required' }, { status: 400 })

  const follow = await (prisma as any).billFollow.findUnique({
    where: { userId_billId: { userId: user.id, billId } },
  })

  return NextResponse.json({ following: !!follow })
}

// POST /api/bills/follow  { billId } → toggle follow
export async function POST(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let billId: string
  try {
    const body = await req.json()
    billId = body?.billId
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  if (typeof billId !== 'string' || !billId) return NextResponse.json({ error: 'billId required' }, { status: 400 })

  try {
    const bill = await prisma.bill.findUnique({ where: { id: billId }, select: { status: true, latestActionText: true } })
    if (!bill) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })

    const { count } = await prisma.billFollow.deleteMany({ where: { userId: user.id, billId } })
    if (count > 0) return NextResponse.json({ following: false })
    // skipDuplicates: two quick clicks must not fail on the second insert.
    // seenStatus: alerts are for what happens after this, not what already has.
    await prisma.billFollow.createMany({ data: [{ userId: user.id, billId, seenStatus: billStage(bill) }], skipDuplicates: true })
    return NextResponse.json({ following: true })
  } catch (e) {
    console.error('[follow] DB error:', e)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
