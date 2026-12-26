// Public: a member's official portrait for emails, from the public-domain
// congress-legislators image set. When there is no portrait yet (new members
// in their first days), it draws a navy circle with the member's initials
// instead: email can't swap in a fallback for a broken image.
import { ImageResponse } from 'next/og'
import prisma from '@/lib/prisma'

const BIOGUIDE = /^[A-Z]\d{6}$/
const CACHE = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800'

function initialsImage(initials: string) {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0A2463', color: '#ffffff', fontSize: 64, fontWeight: 700, borderRadius: 9999 }}>
        {initials || '?'}
      </div>
    ),
    { width: 176, height: 176, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } },
  )
}

export async function GET(_req: Request, { params }: { params: Promise<{ bioguideId: string }> }) {
  const { bioguideId } = await params
  if (!BIOGUIDE.test(bioguideId)) return new Response('Not found', { status: 404 })

  try {
    const res = await fetch(`https://unitedstates.github.io/images/congress/225x275/${bioguideId}.jpg`, { next: { revalidate: 86400 }, signal: AbortSignal.timeout(5_000) })
    if (res.ok) {
      return new Response(await res.arrayBuffer(), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': CACHE } })
    }
  } catch { /* fall through to initials */ }

  const rep = await prisma.representative.findUnique({ where: { bioguideId }, select: { firstName: true, lastName: true } })
  const initials = rep ? `${rep.firstName[0] ?? ''}${rep.lastName[0] ?? ''}`.toUpperCase() : ''
  return initialsImage(initials)
}
