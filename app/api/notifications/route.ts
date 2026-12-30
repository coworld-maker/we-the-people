import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { UserService } from '@/lib/services/userService'
import prisma from '@/lib/prisma'

const SHOWN = 50

// GET /api/notifications  → { notifications, unreadCount }
export async function GET() {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: user.id },
      // Unread first, so a busy week can't push an alert out of reach unseen.
      orderBy: [{ read: 'asc' }, { createdAt: 'desc' }],
      take: SHOWN,
      include: {
        bill: { select: { id: true, congress: true, billType: true, billNumber: true, shortTitle: true, title: true } },
      },
    }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ])

  return NextResponse.json({ notifications, unreadCount })
}

// PATCH /api/notifications { ids }  → mark the ones the bell showed as read
export async function PATCH(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const ids: unknown = (await req.json().catch(() => null))?.ids
  if (!Array.isArray(ids) || ids.length > SHOWN || !ids.every(i => typeof i === 'string')) {
    return NextResponse.json({ error: 'ids required' }, { status: 400 })
  }
  await prisma.notification.updateMany({
    where: { userId: user.id, read: false, id: { in: ids } },
    data: { read: true },
  })

  return NextResponse.json({ ok: true })
}
