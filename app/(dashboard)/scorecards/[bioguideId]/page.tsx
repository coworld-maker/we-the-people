// app/(dashboard)/scorecards/[bioguideId]/page.tsx
import type { Metadata } from 'next'
import prisma from '@/lib/prisma'
import { nameToAbbr } from '@/lib/utils/state-codes'
import ScorecardDetailPage from '@/components/scorecards/ScorecardDetailPage'

// Metadata is the only server work here (the scorecard itself loads in the
// browser), so cache it like the bill pages do. Name, party and seat rarely
// change, so weekly is plenty: each rebuild is a Vercel ISR write.
export const revalidate = 604800

// Without this, `revalidate` alone did nothing: a [param] route with no
// generateStaticParams rendered on every request (private, no-store; 557
// renders and 31s of CPU in 12 hours, 2026-12-09). Build none at deploy time;
// each scorecard is rendered on its first visit and then served from the cache.
export async function generateStaticParams() {
  return []
}

// Every scorecard used to be titled "Official Scorecard": search results,
// browser tabs and link previews didn't say whose it was.
export async function generateMetadata({ params }: { params: Promise<{ bioguideId: string }> }): Promise<Metadata> {
  const { bioguideId } = await params
  const rep = await prisma.representative
    .findUnique({
      where: { bioguideId },
      select: { fullName: true, party: true, state: true, district: true, chamber: true },
    })
    .catch(() => null)
  if (!rep) return { title: 'Official Scorecard' }

  // Representative.state is the full name ("Delaware"); at-large seats have no district.
  const st = nameToAbbr(rep.state) ?? rep.state
  const seat = rep.chamber === 'Senate' || !rep.district ? st : `${st}-${rep.district}`
  const office = rep.chamber === 'Senate' ? 'Sen.' : 'Rep.'
  const title = `${rep.fullName} (${rep.party}-${seat}) voting record`
  const description =
    `How ${office} ${rep.fullName} (${rep.party}-${seat}) voted on bills in Congress: Yea and Nay record, ` +
    'attendance and party-line voting, from official roll calls.'
  return {
    title, // the root layout's template appends "| Democracy Unlocked"
    description,
    alternates: { canonical: `/scorecards/${bioguideId}` },
    openGraph: { title, description, url: `/scorecards/${bioguideId}` },
  }
}

export default async function Page() {
  return <ScorecardDetailPage />
}
