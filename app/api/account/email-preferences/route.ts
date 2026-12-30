import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'

/**
 * Weekly email on or off (User.emailNotifications, which the digest filters on).
 * Asked on the dashboard; the digest's unsubscribe link lands on /account/privacy.
 * Every answer is dated, because the privacy policy promises we email only with consent.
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
    data: { emailNotifications: body.emailNotifications, emailChoiceAt: new Date() },
    select: { emailNotifications: true },
  })
  return NextResponse.json(updated)
}
