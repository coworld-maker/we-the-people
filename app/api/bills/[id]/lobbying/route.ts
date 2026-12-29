import { NextResponse } from 'next/server'
import { lobbyingRows } from '@/lib/data/lobbying'

// Every stored lobbying registration for a bill, for the bill page's "Show all"
// button: the page itself carries only the first few, because a heavily lobbied
// bill has hundreds. Public filings, read from our database only, and cached
// for a day at the edge since they change quarterly.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const registrations = await lobbyingRows(id)
  // Not an empty list: that would read as "nobody lobbied".
  if (!registrations) return NextResponse.json({ error: 'Could not load lobbying filings.' }, { status: 503 })
  return NextResponse.json(
    { registrations },
    { headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' } },
  )
}
