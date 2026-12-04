// Public: unsubscribe from the account-free digest. GET is the footer link;
// POST is RFC 8058 one-click (List-Unsubscribe-Post) from Gmail/Apple Mail.
// The row is deleted, so the encrypted email is gone too.
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'

async function remove(token: string): Promise<boolean> {
  if (!/^[a-f0-9]{48}$/.test(token)) return false
  const { count } = await prisma.digestSubscriber.deleteMany({ where: { unsubToken: token } })
  return count > 0
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const ok = await remove(url.searchParams.get('token') ?? '')
  return NextResponse.redirect(new URL(`/digest?status=${ok ? 'unsubscribed' : 'invalid'}`, url), 303)
}

export async function POST(req: Request) {
  await remove(new URL(req.url).searchParams.get('token') ?? '')
  return NextResponse.json({ ok: true })
}
