import {
  Vote, MapPin, TrendingUp, ExternalLink, AlertCircle,
  Users, BarChart3, Star,
} from 'lucide-react'
import { CivicService } from '@/lib/services/civicService'
import { KEY_GOV_RACES_2026 } from '@/lib/data/governorRaces'
import { senateRatingsFor } from '@/lib/data/forecasts'
import {
  RESULTS_CHECKED, SENATE_RESULTS_2026, SENATE_AFTER_2026, GOV_WINNERS_2026, HOUSE_RESULTS_2026,
} from '@/lib/data/results2026'
import { abbrToName } from '@/lib/utils/state-codes'
import ElectionsClient from '@/components/elections/ElectionsClient'
import ForecastRatings, { ForecastSources } from '@/components/elections/ForecastRatings'

export const metadata = {
  title: 'Elections',
  description: '2026 midterm results for the Senate, House and key governor races, plus upcoming elections and runoffs.',
}

// Results are hand-entered and double-sourced in lib/data/results2026.ts.
// Governor nominees live in lib/data/governorRaces.ts and the final
// pre-election ratings in lib/data/forecasts.ts, shared with /ballot/[code].

const ELECTION_RESOURCES = [
  { label: 'Vote.gov', desc: 'Register and find your polling place', href: 'https://vote.gov', icon: Vote },
  { label: 'Ballotpedia', desc: 'Candidate profiles and ballot measures', href: 'https://ballotpedia.org', icon: BarChart3 },
  { label: 'Can I Vote?', desc: 'NASS voter registration lookup', href: 'https://www.nass.org/can-I-vote', icon: Users },
  { label: 'Google Elections', desc: 'Your personalized ballot info', href: 'https://elections.google.com', icon: MapPin },
]

const PARTY_CLS: Record<string, string> = {
  R: 'text-red-600 font-bold',
  D: 'text-blue-600 font-bold',
  I: 'text-gray-600 font-bold',
}

const PARTY_NAME: Record<string, string> = { D: 'Democratic', R: 'Republican', I: 'Independent' }

function FlipBadge({ party }: { party: string }) {
  return (
    <span className="inline-flex items-center h-5 px-1.5 rounded border text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200">
      {PARTY_NAME[party] ?? party} gain
    </span>
  )
}

// Refreshed hourly for the Google Civic list of upcoming elections; the
// results themselves only change when lib/data/results2026.ts does.
export const revalidate = 3600

export default async function ElectionsPage() {
  const configured = CivicService.isConfigured()
  const civicElections = configured ? await CivicService.getElections() : []

  const today = new Date().toISOString().slice(0, 10)
  const upcoming = civicElections.filter(e => e.electionDay >= today)
  const recent   = civicElections.filter(e => e.electionDay <  today).slice(-5).reverse()

  const senateFlips = SENATE_RESULTS_2026.filter(r => r.flip).length
  const house = HOUSE_RESULTS_2026
  const housePending = 435 - house.d - house.r

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-2">
          <Vote className="w-5 h-5 text-[--accent]" />
          <h1 className="font-display text-2xl font-extrabold text-[--text]">Elections</h1>
        </div>
        <p className="text-sm text-[--text-secondary]">
          2026 midterm results, upcoming runoffs and special elections
        </p>
      </div>

      {/* Results banner */}
      <div className="hero-gradient rounded-2xl p-6 sm:p-8 mb-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 bg-white/5 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10">
          <p className="text-white/70 text-sm font-medium uppercase tracking-wider mb-1">November 3, 2026</p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mb-1">
            2026 Midterm Results
          </h2>
          <p className="text-white/80 text-sm">
            The new Congress is sworn in January 3, 2027. Results as called by news organizations, checked {RESULTS_CHECKED}.
          </p>
        </div>
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6">
          <div className="bg-white/10 border border-white/20 rounded-2xl px-5 py-4 backdrop-blur-sm">
            <p className="text-white/70 text-xs font-semibold uppercase tracking-wider">Senate · 51 for a majority</p>
            <p className="font-display text-2xl font-extrabold text-white mt-1">
              {SENATE_AFTER_2026.d + SENATE_AFTER_2026.i} D &ndash; {SENATE_AFTER_2026.r} R
            </p>
            <p className="text-white/70 text-xs mt-1">
              {SENATE_AFTER_2026.d} Democrats and {SENATE_AFTER_2026.i} independents who caucus with them · {senateFlips} seats changed party
            </p>
          </div>
          <div className="bg-white/10 border border-white/20 rounded-2xl px-5 py-4 backdrop-blur-sm">
            <p className="text-white/70 text-xs font-semibold uppercase tracking-wider">House · 218 for a majority</p>
            <p className="font-display text-2xl font-extrabold text-white mt-1">
              {house.d} D &ndash; {house.r} R
            </p>
            <p className="text-white/70 text-xs mt-1">
              {housePending} seat{housePending === 1 ? '' : 's'} still undecided · Democrats net +{house.netChangeD}
            </p>
          </div>
        </div>
      </div>

      {/* Upcoming elections from Google Civic API */}
      <ElectionsClient
        upcoming={upcoming}
        recent={recent}
        configured={configured}
      />

      {/* Senate results */}
      <section className="mb-8">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <Star className="w-4 h-4 text-amber-500" />
          <h2 className="font-display text-lg font-bold text-[--text]">Senate Results — 2026</h2>
          <span className="text-xs text-[--text-muted] ml-auto">{SENATE_RESULTS_2026.length} races · {senateFlips} changed party</span>
        </div>
        <p className="text-xs text-[--text-muted] mb-4 max-w-3xl">
          The winner and main opponent in each race, with the forecasters&rsquo; final ratings from before
          Election Day for comparison. Each race links to its FEC page.
        </p>

        <div className="card overflow-hidden">
          <div className="divide-y divide-[--border]">
            {SENATE_RESULTS_2026.map(race => {
              const ratings = senateRatingsFor(race.state)
              return (
                <a
                  key={`${race.state}${race.special ? '-special' : ''}`}
                  href={`https://www.fec.gov/data/elections/senate/${race.state}/2026/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-4 px-5 py-3.5 hover:bg-[--surface-secondary] transition-colors"
                >
                  <div className="w-10 h-10 bg-[--surface-secondary] rounded-xl flex items-center justify-center shrink-0 font-display font-extrabold text-sm text-[--accent] group-hover:bg-[--accent-light] transition-colors">
                    {race.state}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[--text] group-hover:text-[--accent] transition-colors">
                        {abbrToName(race.state) ?? race.state}
                      </span>
                      {race.special && (
                        <span className="badge border text-[10px] font-semibold bg-[--surface-secondary] text-[--text-secondary] border-[--border]">
                          Special election
                        </span>
                      )}
                      {race.flip && <FlipBadge party={race.party} />}
                    </div>
                    <p className="mt-1 text-xs text-[--text-secondary]">
                      <span className="font-semibold text-[--text]">{race.winner}</span>{' '}
                      <span className={PARTY_CLS[race.party] ?? 'text-gray-600 font-bold'}>({race.party})</span>
                      <span className="text-[--text-muted]"> won · defeated </span>
                      {race.opponent}{' '}
                      <span className={PARTY_CLS[race.opponentParty] ?? 'text-gray-600 font-bold'}>({race.opponentParty})</span>
                    </p>
                    {ratings && (
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] text-[--text-muted]">Final ratings:</span>
                        <ForecastRatings ratings={ratings} />
                      </div>
                    )}
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-[--text-muted] group-hover:text-[--accent] transition-colors shrink-0 mt-1" />
                </a>
              )
            })}
          </div>
        </div>
        <div className="mt-2">
          <ForecastSources office="senate" />
        </div>
      </section>

      {/* Key Governor races */}
      <section className="mb-8">
        <div className="flex items-center gap-2 mb-4">
          <MapPin className="w-4 h-4 text-purple-500" />
          <h2 className="font-display text-lg font-bold text-[--text]">Key Governor Races — Results</h2>
          <span className="text-xs text-[--text-muted] ml-auto">Closest pre-election ratings first</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {KEY_GOV_RACES_2026.map(race => {
            const winnerName = GOV_WINNERS_2026[race.state]
            const winner = race.candidates.find(c => c.name === winnerName)
            const loser = race.candidates.find(c => c.name !== winnerName)
            return (
              <a
                key={race.state}
                href={`https://ballotpedia.org/${race.name.replace(/ /g, '_')}_gubernatorial_election,_2026`}
                target="_blank"
                rel="noopener noreferrer"
                className="card group flex items-start gap-3 p-4 hover:border-[--accent] transition-all"
              >
                <div className="w-10 h-10 bg-[--surface-secondary] rounded-xl flex items-center justify-center shrink-0 font-display font-extrabold text-sm text-purple-600 group-hover:bg-purple-50 transition-colors">
                  {race.state}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[--text] group-hover:text-[--accent] transition-colors">
                      {race.name}
                    </span>
                    {winner && winner.party !== race.party && <FlipBadge party={winner.party} />}
                  </div>
                  {winner ? (
                    <p className="text-xs text-[--text-secondary] mt-0.5">
                      <span className="font-semibold text-[--text]">{winner.name}</span>{' '}
                      <span className={`text-[10px] ${PARTY_CLS[winner.party] ?? ''}`}>({winner.party})</span>
                      {loser && (
                        <>
                          <span className="text-[--text-muted]"> won · defeated </span>
                          {loser.name} <span className={`text-[10px] ${PARTY_CLS[loser.party] ?? ''}`}>({loser.party})</span>
                        </>
                      )}
                    </p>
                  ) : (
                    <p className="text-xs text-[--text-muted] mt-0.5">Result not yet entered.</p>
                  )}
                  <p className="text-[10px] text-[--text-muted] mt-0.5">
                    Outgoing: {race.incumbent} <span className={PARTY_CLS[race.party] ?? ''}>({race.party})</span>
                  </p>
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-[--text-muted]">Final ratings:</span>
                    <ForecastRatings ratings={race.ratings} />
                  </div>
                </div>
              </a>
            )
          })}
        </div>
        <div className="mt-2">
          <ForecastSources office="governor" />
        </div>
      </section>

      {/* House results */}
      <section className="mb-8">
        <div className="card p-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center shrink-0">
              <TrendingUp className="w-6 h-6 text-emerald-600" />
            </div>
            <div className="flex-1">
              <h2 className="font-display text-base font-bold text-[--text] mb-1">U.S. House of Representatives — Results</h2>
              <p className="text-sm text-[--text-secondary] mb-4">
                All 435 seats were on the ballot; 218 is a majority. Democrats have won {house.d} seats so far,
                a net gain of {house.netChangeD}, and will hold the majority in the new Congress.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
                {[
                  { label: 'Democrats', value: String(house.d), color: 'text-blue-600' },
                  { label: 'Republicans', value: String(house.r), color: 'text-red-600' },
                  { label: 'Undecided', value: String(housePending), color: 'text-[--text]' },
                  { label: 'Majority', value: '218', color: 'text-[--text]' },
                ].map(s => (
                  <div key={s.label} className="bg-[--surface-secondary] rounded-lg p-3 text-center">
                    <p className={`font-display text-xl font-extrabold ${s.color}`}>{s.value}</p>
                    <p className="text-[10px] text-[--text-muted] mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
              {house.pending.length > 0 && (
                <p className="text-[10px] text-[--text-muted] mb-4">
                  Still undecided: {house.pending.join('; ')}.
                </p>
              )}
              <a
                href="https://ballotpedia.org/United_States_House_of_Representatives_elections,_2026"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-[--accent] font-semibold hover:underline"
              >
                District-by-district results on Ballotpedia <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Resources */}
      <section className="mb-8">
        <h2 className="font-display text-lg font-bold text-[--text] mb-4">Election Resources</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {ELECTION_RESOURCES.map(res => (
            <a
              key={res.label}
              href={res.href}
              target="_blank"
              rel="noopener noreferrer"
              className="card group flex items-center gap-4 p-5 hover:border-[--accent] transition-all"
            >
              <div className="w-10 h-10 bg-[--accent-light] rounded-xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <res.icon className="w-5 h-5 text-[--accent]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[--text] group-hover:text-[--accent] transition-colors">{res.label}</p>
                <p className="text-xs text-[--text-muted]">{res.desc}</p>
              </div>
              <ExternalLink className="w-4 h-4 text-[--text-muted] group-hover:text-[--accent] transition-colors shrink-0" />
            </a>
          ))}
        </div>
      </section>

      {/* Disclaimer */}
      <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          Results are race calls by the Associated Press and Fox News, each checked against a second source and entered
          by hand (last checked {RESULTS_CHECKED}). They are not certified results; each state certifies its own.
          The ratings shown are the Cook Political Report, Sabato&apos;s Crystal Ball and Inside Elections forecasts from
          before Election Day. Democracy Unlocked doesn&apos;t make predictions and is not affiliated with any campaign,
          party or forecaster.
        </p>
      </div>
    </div>
  )
}
