import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'

/**
 * Self-serve email opt-out. The digest's "Unsubscribe" link lands on
 * /account/privacy, which used to say "write to us" — this lets the user
 * flip User.emailNotifications (the flag the digest cron already filters on).
 * Only ever touches the signed-in user's own row.
 */
async function signedInUser() {
  const { userId: clerkId } = await auth()
  if (!clerkId) return null
  return prisma.user.findUnique({ where: { clerkId }, select: { id: true, emailNotifications: true } })
}

export async function GET() {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ emailNotifications: user.emailNotifications })
}

export async function POST(req: Request) {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (typeof body?.emailNotifications !== 'boolean') {
    return NextResponse.json({ error: 'emailNotifications must be true or false' }, { status: 400 })
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { emailNotifications: body.emailNotifications },
    select: { emailNotifications: true },
  })
  return NextResponse.json(updated)
}
