import { NextResponse } from 'next/server'
import { latestTerm, termHasEnded } from '@/lib/congressTerms'
import { stateParam } from '@/lib/utils/params'
import { httpUrl } from '@/lib/utils/http-url'

const CONGRESS_API_KEY = process.env.CONGRESS_API_KEY

/** Congress.gov lists "Cantwell, Maria" / "Smith, John, Jr."; the site shows
 *  names first-name-first everywhere else, so flip them here. */
function firstLast(name: string | null | undefined): string {
  const parts = (name ?? '').split(',').map(p => p.trim()).filter(Boolean)
  if (parts.length < 2) return (name ?? '').trim()
  const [last, first, ...suffix] = parts
  return [first, last, ...suffix].join(' ')
}

export async function GET(request: Request) {

  const { searchParams } = new URL(request.url)
  // Goes into the Congress.gov address below, next to our API key: only a real
  // state code gets that far, never "../bill" or "GA?limit=250".
  const state = stateParam(searchParams.get('state'))
  const districtFilter = searchParams.get('district') // optional — filters House members to specific district

  if (!state) return NextResponse.json({ error: 'A valid state is required' }, { status: 400 })

  try {
    const representatives: any[] = []

    if (!CONGRESS_API_KEY) {
      return NextResponse.json({
        representatives: [],
        error: 'Congress API key not configured. Use the external links below to find your representatives.',
      })
    }

    const membersUrl = `https://api.congress.gov/v3/member/${state}?api_key=${CONGRESS_API_KEY}&currentMember=true&limit=50`

    const res = await fetch(membersUrl, {
      headers: { 'Accept': 'application/json' },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(10_000),
    })

    if (res.ok) {
      const data = await res.json()
      const members = data.members || []

      for (const member of members) {
        // currentMember=true can still include someone whose term closed (an
        // appointed senator after the special election), and terms aren't in
        // date order, so read the latest one explicitly.
        if (termHasEnded(member.terms)) continue
        const chamber = latestTerm(member.terms)?.chamber === 'Senate' ? 'Senate' : 'House'

        representatives.push({
          name: firstLast(member.name) || `${member.firstName} ${member.lastName}`,
          bioguideId: member.bioguideId || null,
          office: chamber === 'Senate'
            ? 'U.S. Senator'
            : `U.S. Representative${member.district ? ` — District ${member.district}` : ''}`,
          party: member.partyName === 'Republican' ? 'R'
            : member.partyName === 'Democratic' ? 'D'
            : member.partyName?.[0] || 'I',
          state: member.state || state,
          district: member.district ? String(member.district) : null,
          phone: null,
          // Not member.url: that is Congress.gov's API address, not a website.
          website: httpUrl(member.officialWebsiteUrl),
          chamber,
          depiction: member.depiction?.imageUrl || null,
        })
      }
    } else {
      // An empty list here read as "your state has no members of Congress".
      console.error('Congress API error:', res.status)
      return NextResponse.json({ error: 'Congress.gov isn’t responding right now. Try again in a few minutes.' }, { status: 502 })
    }

    // If a district filter was provided, keep both senators + only the matching
    // House member. district === null means at-large (the state's only rep).
    const filtered = districtFilter
      ? representatives.filter(r =>
          r.chamber === 'Senate' ||
          (r.chamber === 'House' && (r.district === districtFilter || r.district === null))
        )
      : representatives

    filtered.sort((a, b) => {
      if (a.chamber === 'Senate' && b.chamber !== 'Senate') return -1
      if (a.chamber !== 'Senate' && b.chamber === 'Senate') return 1
      return a.name.localeCompare(b.name)
    })

    return NextResponse.json({ representatives: filtered, totalHouseMembers: representatives.filter(r => r.chamber === 'House').length })
  } catch (error: any) {
    console.error('Representative lookup error:', error)
    return NextResponse.json({ error: 'Failed to look up representatives.' }, { status: 500 })
  }
}
