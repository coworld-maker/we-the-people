/**
 * /ballot/[code] — the Nov 3, 2026 federal election in one state: who won
 * the Senate and governor races we track, and the House members serving
 * until the new Congress is sworn in on Jan 3, 2027.
 *
 * Before the election this was "what's on your ballot"; the URL is kept
 * because it's indexed and linked. Results come from the hand-checked,
 * double-sourced lib/data/results2026.ts; the House roster from our nightly
 * member sync. We don't hold district-by-district House results, so the
 * page links to them instead of guessing.
 */

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ExternalLink, Vote, Landmark, Users, ArrowRight } from 'lucide-react'
import prisma from '@/lib/prisma'
import { governorRaceFor } from '@/lib/data/governorRaces'
import { senateRatingsFor } from '@/lib/data/forecasts'
import { RESULTS_CHECKED, SENATE_RESULTS_2026, GOV_WINNERS_2026, HOUSE_RESULTS_2026 } from '@/lib/data/results2026'
import ForecastRatings, { ForecastSources } from '@/components/elections/ForecastRatings'
import { ABBR_TO_NAME, abbrToName } from '@/lib/utils/state-codes'

// Re-rendered hourly: the member roster changes daily at most.
export const revalidate = 3600

export async function generateStaticParams() {
  return Object.keys(ABBR_TO_NAME).map(code => ({ code: code.toLowerCase() }))
}

const PARTY_CLS: Record<string, string> = {
  R: 'text-red-600 font-bold',
  D: 'text-blue-600 font-bold',
  I: 'text-gray-600 font-bold',
}
const PARTY_NAME: Record<string, string> = { D: 'Democratic', R: 'Republican', I: 'Independent' }

/** The state's Senate and key-governor results, when it had either. */
function stateResults(code: string) {
  const senate = SENATE_RESULTS_2026.find(r => r.state === code) ?? null
  const govRace = governorRaceFor(code) ?? null
  const govWinner = govRace?.candidates.find(c => c.name === GOV_WINNERS_2026[code]) ?? null
  const govLoser = govRace && govWinner ? govRace.candidates.find(c => c !== govWinner) ?? null : null
  return { senate, govRace, govWinner, govLoser }
}

/** One plain sentence of who won, for the hero and the page description. */
function summary(stateName: string, code: string): string {
  const { senate, govWinner } = stateResults(code)
  const parts: string[] = []
  if (senate) parts.push(`${senate.winner} (${senate.party}) won the U.S. Senate race`)
  if (govWinner) parts.push(`${govWinner.name} (${govWinner.party}) was elected governor`)
  if (!parts.length) return `${stateName} elected its U.S. House delegation on November 3, 2026.`
  return `${parts.join(', and ')} in ${stateName} on November 3, 2026.`
}

function ballotpediaHouseUrl(stateName: string) {
  return `https://ballotpedia.org/United_States_House_of_Representatives_elections_in_${stateName.replace(/ /g, '_')},_2026`
}

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const name = abbrToName(code)
  if (!name) return { title: 'Election results' }
  return {
    title: `2026 election results in ${name}`,
    description: `${summary(name, code.toUpperCase())} Plus the House members serving ${name} and links to district results.`,
  }
}

export default async function StateResultsPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = raw.toUpperCase()
  const stateName = abbrToName(code)
  if (!stateName) notFound()

  const members = await prisma.representative
    .findMany({
      where: { currentTerm: true, state: stateName },
      select: { bioguideId: true, fullName: true, party: true, district: true, chamber: true },
    })
    .catch(() => [])

  const house = members
    .filter(m => m.chamber === 'House')
    .sort((a, b) => Number(a.district ?? 0) - Number(b.district ?? 0))
  const senators = members.filter(m => m.chamber === 'Senate')

  const { senate, govRace, govWinner, govLoser } = stateResults(code)
  const senateRatings = senateRatingsFor(code)
  // Undecided House seats are listed by state name in the results file.
  const housePending = HOUSE_RESULTS_2026.pending.filter(p => p.startsWith(stateName))

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="hero-gradient rounded-2xl px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex items-center gap-2 mb-1">
          <Vote className="w-5 h-5 text-white/80" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
            November 3, 2026 · Results
          </span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white mb-2">
          2026 election results in {stateName}
        </h1>
        <p className="text-sm text-white/75">{summary(stateName, code)}</p>
      </div>

      {senate && (
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <h2 className="font-display text-sm font-bold text-[--text]">
              U.S. Senate{senate.special ? ' — special election' : ''}
            </h2>
            {senate.flip && (
              <span className="inline-flex items-center h-5 px-1.5 rounded border text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200">
                {PARTY_NAME[senate.party] ?? senate.party} gain
              </span>
            )}
          </div>
          <p className="text-sm text-[--text-secondary]">
            <span className="font-semibold text-[--text]">{senate.winner}</span>{' '}
            <span className={PARTY_CLS[senate.party] ?? 'text-gray-600 font-bold'}>({senate.party})</span>
            {' '}won, defeating {senate.opponent}{' '}
            <span className={PARTY_CLS[senate.opponentParty] ?? 'text-gray-600 font-bold'}>({senate.opponentParty})</span>.
          </p>
          {senate.special && (
            <p className="text-[11px] text-[--text-muted] mt-1">Special election for the remainder of the term, which ends in January 2029.</p>
          )}
          {senateRatings && (
            <div className="mt-3 space-y-1">
              <p className="text-[11px] text-[--text-muted]">Final ratings before Election Day:</p>
              <ForecastRatings ratings={senateRatings} />
              <ForecastSources office="senate" />
            </div>
          )}
        </div>
      )}

      {govRace && govWinner && (
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <h2 className="font-display text-sm font-bold text-[--text]">Governor</h2>
            {govWinner.party !== govRace.party && (
              <span className="inline-flex items-center h-5 px-1.5 rounded border text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200">
                {PARTY_NAME[govWinner.party] ?? govWinner.party} gain
              </span>
            )}
          </div>
          <p className="text-sm text-[--text-secondary]">
            <span className="font-semibold text-[--text]">{govWinner.name}</span>{' '}
            <span className={PARTY_CLS[govWinner.party] ?? ''}>({govWinner.party})</span>
            {govLoser && (
              <>
                {' '}won, defeating {govLoser.name}{' '}
                <span className={PARTY_CLS[govLoser.party] ?? ''}>({govLoser.party})</span>
              </>
            )}
            .
          </p>
          <p className="text-[11px] text-[--text-muted] mt-1">
            Outgoing governor: {govRace.incumbent} ({govRace.party})
          </p>
          <div className="mt-3 space-y-1">
            <p className="text-[11px] text-[--text-muted]">Final ratings before Election Day:</p>
            <ForecastRatings ratings={govRace.ratings} />
            <ForecastSources office="governor" />
          </div>
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center gap-2 mb-1">
          <Landmark className="w-4 h-4 text-[--accent]" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold text-[--text]">U.S. House</h2>
        </div>
        <p className="text-xs text-[--text-muted] mb-3">
          {house.length === 1 ? 'The seat was' : 'Every seat was'} on the ballot. These are the
          members serving {stateName} until the new Congress is sworn in on January 3, 2027.{' '}
          <a
            href={ballotpediaHouseUrl(stateName)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[--accent] font-semibold hover:underline inline-flex items-center gap-0.5"
          >
            District-by-district results <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </p>
        {housePending.length > 0 && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
            Still undecided: {housePending.join('; ')}.
          </p>
        )}
        <ul className="divide-y divide-[--border]">
          {house.map(m => (
            <li key={m.bioguideId}>
              <Link
                href={`/scorecards/${m.bioguideId}`}
                className="flex items-center justify-between gap-2 py-2.5 min-h-[44px] group"
              >
                <span className="text-sm text-[--text]">
                  {m.district ? `District ${m.district}` : 'At-large'} · {m.fullName}{' '}
                  <span className={PARTY_CLS[m.party] ?? 'text-gray-600 font-bold'}>({m.party})</span>
                </span>
                <ArrowRight className="w-4 h-4 text-[--text-muted] group-hover:text-[--accent] shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
          {!house.length && (
            <li className="py-2 text-sm text-[--text-muted]">No House members on file for {stateName}.</li>
          )}
        </ul>
      </div>

      {senators.length > 0 && (
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-1">
            <Users className="w-4 h-4 text-[--accent]" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-[--text]">Your senators now</h2>
          </div>
          <p className="text-xs text-[--text-muted] mb-3">
            Senate terms last six years, so at most one seat per state is usually up in an election.
            {senate ? ' The 2026 winner takes office on January 3, 2027.' : ''}
          </p>
          <ul className="divide-y divide-[--border]">
            {senators.map(s => (
              <li key={s.bioguideId}>
                <Link
                  href={`/scorecards/${s.bioguideId}`}
                  className="flex items-center justify-between gap-2 py-2.5 min-h-[44px] group"
                >
                  <span className="text-sm text-[--text]">
                    {s.fullName} <span className={PARTY_CLS[s.party] ?? 'text-gray-600 font-bold'}>({s.party})</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-[--text-muted] group-hover:text-[--accent] shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card p-5">
        <h2 className="font-display text-sm font-bold text-[--text] mb-1">Hold them to it</h2>
        <p className="text-sm text-[--text-secondary] mb-3">
          Follow the bills your representatives vote on — the full text and the roll calls — and
          compare their votes with yours. No account needed to browse.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/bills" className="btn-primary text-xs px-4 py-2">Browse bills</Link>
          <Link
            href="/elections"
            className="text-xs font-semibold text-[--accent] inline-flex items-center min-h-[44px] px-2 hover:underline"
          >
            All 2026 results <ArrowRight className="w-3 h-3 ml-1" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <p className="text-xs text-[--text-muted] text-center px-4">
        Results are race calls by the Associated Press and Fox News, checked against a second source
        (last checked {RESULTS_CHECKED}); {stateName} certifies the official results. Federal races
        only — {stateName}&rsquo;s election office has state and local results. Democracy Unlocked is not
        affiliated with any campaign, party or election authority.
      </p>
    </div>
  )
}
