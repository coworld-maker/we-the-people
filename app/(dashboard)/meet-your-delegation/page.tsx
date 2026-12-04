import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import RepAvatar from '@/components/ui/RepAvatar'
import DigestSignup from '@/components/digest/DigestSignup'
import { lookupZip } from '@/lib/data/zip-lookup'
import { abbrToName } from '@/lib/utils/state-codes'
import { congressForDate } from '@/lib/bill-status'
import { meetDelegation, fmtUsd } from '@/lib/data/newDelegation'

export const metadata: Metadata = {
  title: 'Meet your delegation in Congress',
  description: 'Enter your ZIP: your two senators and your House member, who is new, their committees, and who funds their campaigns. Public records only.',
  alternates: { canonical: '/meet-your-delegation' },
}

const PARTY: Record<string, string> = { D: 'Democrat', R: 'Republican', I: 'Independent' }
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`

export default async function MeetYourDelegation({ searchParams }: { searchParams: Promise<{ zip?: string; d?: string }> }) {
  const { zip: zipRaw, d } = await searchParams
  const zip = /^\d{5}$/.test(zipRaw ?? '') ? zipRaw! : null
  const congress = congressForDate()
  const found = zip ? lookupZip(zip) : null

  // A ZIP that spans districts needs a pick; we never guess.
  const [pickState, pickDistrict] = (d ?? '').toUpperCase().split('-')
  const match = found
    ? (found.matches.length === 1 ? found.matches[0]
      : found.matches.find(m => m.state === pickState && m.district === pickDistrict)) ?? null
    : null
  const members = match ? await meetDelegation(match.state, match.district) : []
  const label = match ? (match.district === '0' ? `${match.state} at-large` : `${match.state}-${match.district}`) : ''

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[--text-muted]">The {ordinal(congress)} Congress</p>
        <h1 className="font-display text-3xl font-bold text-[--text] mt-1">Meet your delegation</h1>
        <p className="mt-2 text-sm text-[--text-secondary] max-w-2xl">
          Your two senators and your House member: who is new, which committees they sit on, and where their campaign money comes from. From Congress.gov, the congress-legislators project and the FEC.
        </p>
        <form method="get" className="mt-5 flex gap-2 max-w-sm">
          <label htmlFor="meet-zip" className="sr-only">ZIP code</label>
          <input id="meet-zip" name="zip" defaultValue={zip ?? ''} required inputMode="numeric" pattern="\d{5}" maxLength={5}
            autoComplete="postal-code" placeholder="Your ZIP code"
            className="flex-1 px-4 py-2.5 rounded-xl border border-[--border] bg-[--surface-secondary] text-sm text-[--text] focus:outline-none focus:ring-2 focus:ring-[--accent]/40" />
          <button className="px-4 min-h-[44px] rounded-xl bg-[--accent] text-white text-sm font-semibold hover:bg-[--accent-hover]">Look up</button>
        </form>
        {zipRaw && !zip && <p className="mt-2 text-xs text-red-600">Enter a valid 5-digit ZIP code.</p>}
        {zip && !found && <p className="mt-2 text-xs text-red-600">We couldn&apos;t find that ZIP. Try a nearby one.</p>}
      </div>

      {found && !match && (
        <div className="card p-5">
          <p className="text-sm font-semibold text-[--text]">ZIP {zip} spans {found.matches.length} districts</p>
          <p className="text-xs text-[--text-muted] mt-1">Pick the one on your voter card; we won&apos;t guess.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {found.matches.map(m => (
              <Link key={`${m.state}-${m.district}`} href={`/meet-your-delegation?zip=${zip}&d=${m.state}-${m.district}`}
                className="px-4 py-2 min-h-[44px] inline-flex items-center rounded-xl border border-[--border] text-sm font-medium hover:border-[--accent]">
                {abbrToName(m.state) ?? m.state}{m.district !== '0' ? ` · District ${m.district}` : ' · at-large'}
              </Link>
            ))}
          </div>
        </div>
      )}

      {match && (
        <section aria-labelledby="delegation-heading" className="space-y-4">
          <h2 id="delegation-heading" className="font-display text-lg font-bold text-[--text]">Your delegation · {label}</h2>
          {members.length === 0 && <p className="text-sm text-[--text-muted]">No current members found for {label}.</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            {members.map(m => (
              <article key={m.bioguideId} className="card p-5 space-y-4">
                <div className="flex items-center gap-3">
                  <RepAvatar bioguideId={m.bioguideId} fullName={m.fullName} party={m.party} size="md" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[--text] truncate">{m.fullName}</p>
                    <p className="text-xs text-[--text-muted]">{m.chamber === 'Senate' ? 'Senator' : 'Representative'} · {PARTY[m.party] ?? m.party}</p>
                  </div>
                </div>
                <p className="text-xs">
                  {m.isNew
                    ? <span className="badge border bg-[--accent]/10 text-[--accent] border-[--accent]/30">New to the {m.chamber} this Congress</span>
                    : m.sinceYear
                      ? <span className="text-[--text-secondary]">In the {m.chamber} since {m.sinceYear}</span>
                      : null}
                </p>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[--text-muted]">Committees</p>
                  {m.committees.length > 0
                    ? <ul className="mt-1 text-sm text-[--text] space-y-0.5">{m.committees.slice(0, 6).map(c => <li key={c}>{c}</li>)}</ul>
                    : <p className="mt-1 text-sm text-[--text-muted]">Not yet assigned.</p>}
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[--text-muted]">Top employers of individual donors</p>
                  {m.donors ? (
                    <>
                      <ul className="mt-1 text-sm text-[--text] space-y-0.5">
                        {m.donors.employers.map(e => (
                          <li key={e.employer} className="flex justify-between gap-2"><span className="truncate">{e.employer}</span><span className="tabular-nums text-[--text-muted]">{fmtUsd(e.total)}</span></li>
                        ))}
                      </ul>
                      <p className="mt-1 text-[11px] text-[--text-muted]">Itemized gifts from people who listed that employer, {Number(m.donors.cycle) - 1}–{m.donors.cycle} cycle. Not money from the organization. FEC.</p>
                    </>
                  ) : <p className="mt-1 text-sm text-[--text-muted]">No FEC data on file yet.</p>}
                </div>
                <Link href={`/scorecards/${m.bioguideId}`} className="inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-[--accent] hover:underline">
                  Voting record <ArrowRight className="w-4 h-4" />
                </Link>
              </article>
            ))}
          </div>
          <p className="text-xs text-[--text-muted]">
            Committee assignments for a new Congress are usually set in January; until the House and Senate publish them, this shows the latest published list.
          </p>
          {members.length > 0 && <DigestSignup zip={zip!} state={match.state} district={match.district} heading="Get their votes by email every Monday" />}
        </section>
      )}
    </div>
  )
}
