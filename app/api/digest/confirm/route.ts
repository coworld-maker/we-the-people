// Public: the link in the confirmation email. Confirms, then sends the visitor
// to /digest with a status message.
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'

const EXPIRES_MS = 7 * 24 * 3600_000

export async function GET(req: Request) {
  const url = new URL(req.url)
  const token = url.searchParams.get('token') ?? ''
  const to = (status: string) => NextResponse.redirect(new URL(`/digest?status=${status}`, url), 303)
  if (!/^[a-f0-9]{48}$/.test(token)) return to('invalid')

  const sub = await prisma.digestSubscriber.findUnique({ where: { confirmToken: token } })
  if (!sub || Date.now() - sub.updatedAt.getTime() > EXPIRES_MS) return to('invalid')

  await prisma.digestSubscriber.update({
    where: { id: sub.id },
    data: { confirmedAt: new Date(), confirmToken: null },
  })
  return to('confirmed')
}
