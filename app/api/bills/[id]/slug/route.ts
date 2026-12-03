import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { billSlug } from '@/lib/data/billSlug'

// id → readable slug, for middleware.ts: an old /bills/<cuid> link gets a real
// 308 to /bills/119-hr-5304 before the page starts streaming (once a page
// streams, a redirect can only be sent as a 200 + meta refresh). Public data —
// a bill's congress, type and number — and it never changes, so it caches.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const bill = await prisma.bill
    .findUnique({ where: { id }, select: { congress: true, billType: true, billNumber: true } })
    .catch(() => null)
  if (!bill) return NextResponse.json({ slug: null }, { status: 404 })
  return NextResponse.json(
    { slug: billSlug(bill) },
    { headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' } },
  )
}
