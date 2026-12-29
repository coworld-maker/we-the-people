'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import DigestSignup from '@/components/digest/DigestSignup'
import RepAvatar from '@/components/ui/RepAvatar'
import LockGlyph from '@/components/landing/LockGlyph'
import { ArrowRight, Loader2 } from 'lucide-react'
import { useRepVotes, mostRecentBillHref, RepVoteList } from '@/components/representatives/RepVotes'

interface RepLite { fullName: string; party: string; bioguideId: string; district?: string }
interface ZipOption { state: string; district: string; senators: RepLite[]; house: RepLite | null }
interface LookupResult {
  zip: string
  state: string | null
  district: string | null
  senators: RepLite[]
  house: RepLite | null
  /** A fifth of ZIPs span several districts — then no single delegation is right. */
  ambiguous: boolean
  /** 109 ZIPs cross a state line, so the senators differ too, not just the House member. */
  crossState: boolean
  options: ZipOption[]
  /** Senators grouped by state — the only labelled form, and the one to use for
   *  a cross-state ZIP where both pairs are legitimately possible. */
  senatorsByState: Array<{ state: string; senators: RepLite[] }>
}

/** The real bill the page leads with (chosen by rule in lib/data/lobbying.ts). */
export interface FeaturedBill {
  href: string
  code: string // "H.R. 6644"
  title: string
  /** Already law, so "this law", and never an invitation to weigh in. */
  isLaw: boolean
  count: number
  /** count is a floor: "at least N". */
  partial: boolean
  /** Exactly as filed; may be empty. */
  clients: string[]
}

/**
 * Who lobbied on one real bill, stated flatly. The last line is what keeps it
 * fair and must stay readable: a filing says someone lobbied on a bill, not
 * which side they were on or whether it worked.
 */
function FeaturedLobbying({ bill }: { bill: FeaturedBill }) {
  return (
    <div className="rounded-lg bg-white/[0.06] border border-white/15 p-4 sm:p-6">
      <p className="font-mono text-sm text-[#E8B33C]">{bill.code}</p>
      <h2 className="mt-1 font-serif text-xl sm:text-2xl lg:text-3xl leading-snug text-white break-words line-clamp-3">
        {bill.title}
      </h2>
      <p className="mt-3 text-base sm:text-lg leading-relaxed text-[#DCE2F0] break-words">
        <strong className="font-semibold text-white">
          {bill.partial ? 'At least ' : ''}{bill.count.toLocaleString()} lobbying registrations
        </strong>{' '}
        name this {bill.isLaw ? 'law' : 'bill'}
        {bill.clients.length > 0 && (
          // Verbatim from the filings, so mostly capitals: sized down to read
          // as a citation rather than shouting.
          <>, including <span className="text-[0.85em] font-medium text-white">{bill.clients.join(' · ')}</span></>
        )}
        {/* A name ending "INC." already closes the sentence. */}
        {bill.clients.at(-1)?.endsWith('.') ? '' : '.'}
      </p>
      <Link href={`${bill.href}#behind`}
        className="mt-1 inline-flex items-center gap-1 min-h-[44px] font-semibold text-[#E8B33C] hover:underline">
        See who lobbied <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </Link>
      <p className="text-xs sm:text-sm text-[#B7C1D8]">
        From public lobbying filings, which don&apos;t say whether a client was for or against it.
      </p>
    </div>
  )
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The landing hero: who lobbied on one real bill, then the visitor's ZIP to see
 * their own delegation. Results appear as soon as the lookup answers.
 */
export default function CivicHero({ billCount, featured }: { billCount: number; featured: FeaturedBill | null }) {
  const [zip, setZip] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<LookupResult | null>(null)
  // Which district the visitor picked when their ZIP spans several.
  const [picked, setPicked] = useState<ZipOption | null>(null)
  // Focus targets: picking unmounts the focused button, so focus is placed explicitly.
  const zipInputRef = useRef<HTMLInputElement>(null)
  const delegationHeadingRef = useRef<HTMLSpanElement>(null)
  const optionsHeadingRef = useRef<HTMLParagraphElement>(null)
  const firstOptionRef = useRef<HTMLButtonElement>(null)
  // Placed once the target has rendered.
  const pendingFocus = useRef<'delegation' | 'optionsHeading' | 'options' | null>(null)
  // Set on a successful ZIP lookup: dismiss the keyboard, bring results into view.
  const scrollToResults = useRef(false)
  // "Not sure which?" street-address lookup. The address lives only in this
  // component state: sent once in a POST body, never stored or put in a URL.
  const [addrOpen, setAddrOpen] = useState(false)
  const [street, setStreet] = useState('')
  const [addrLoading, setAddrLoading] = useState(false)
  const [addrMsg, setAddrMsg] = useState('')
  const streetRef = useRef<HTMLInputElement>(null)

  function resetAddress() {
    setAddrOpen(false); setStreet(''); setAddrLoading(false); setAddrMsg('')
  }

  useEffect(() => { if (addrOpen) streetRef.current?.focus() }, [addrOpen])

  async function findByAddress(e: React.FormEvent) {
    e.preventDefault()
    if (!result || addrLoading) return
    const s = street.trim()
    if (!s) { setAddrMsg('Enter your street address, like 601 Broad St.'); streetRef.current?.focus(); return }
    setAddrLoading(true); setAddrMsg('')
    try {
      const res = await fetch('/api/landing/district-by-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ street: s.slice(0, 200), zip: result.zip ?? zip }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Address lookup failed. Pick your district above.')
      const match = result.options.find(o => o.state === data.state && o.district === data.district)
      if (match) {
        resetAddress()
        pickDistrict(match)
      } else {
        const label = data.district === '0' ? `${data.state} at-large` : `${data.state}-${data.district}`
        setAddrMsg(`That address is in ${label}, which isn't one of the districts listed for this ZIP. Double-check your ZIP, or pick the district on your voter card.`)
      }
    } catch (err: any) {
      setAddrMsg(err.message)
    } finally {
      setAddrLoading(false)
    }
  }

  async function lookup(e: React.FormEvent) {
    e.preventDefault()
    // The button stays enabled while loading (disabling it drops focus to
    // <body> in Safari/Firefox), so repeat submits are ignored here instead.
    if (loading) return
    if (!/^\d{5}$/.test(zip)) { setError('Enter all five digits of your ZIP code.'); return }
    setLoading(true); setError(''); setResult(null); setPicked(null); resetAddress()
    try {
      const res = await fetch(`/api/landing/reps-by-zip?zip=${zip}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Lookup failed.')
      pendingFocus.current = data.ambiguous ? 'optionsHeading' : 'delegation'
      scrollToResults.current = true
      setResult(data)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  function onZipChange(value: string) {
    const next = value.replace(/\D/g, '').slice(0, 5)
    setZip(next)
    // The results are for the old ZIP.
    if (result) { setResult(null); setPicked(null); resetAddress() }
    if (error) setError('')
  }

  function pickDistrict(o: ZipOption | null) {
    pendingFocus.current = o ? 'delegation' : 'options'
    setPicked(o)
  }

  // After a successful lookup: dismiss the phone keyboard and bring the
  // results heading into view (it clears the sticky header via scroll-mt).
  useEffect(() => {
    if (!result || !scrollToResults.current) return
    scrollToResults.current = false
    zipInputRef.current?.blur()
    const heading = result.ambiguous ? optionsHeadingRef.current : delegationHeadingRef.current
    if (!heading) return
    // Skip the jump when the heading is already comfortably on screen.
    const r = heading.getBoundingClientRect()
    if (r.top >= 96 && r.bottom <= window.innerHeight - 120) return
    heading.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [result])

  // Move focus to whatever the last action produced. After the effect above,
  // whose blur() must not undo it.
  useEffect(() => {
    const want = pendingFocus.current
    if (!want) return
    const el = want === 'delegation' ? delegationHeadingRef.current
      : want === 'optionsHeading' ? optionsHeadingRef.current : firstOptionRef.current
    if (!el) return
    pendingFocus.current = null
    el.focus({ preventScroll: true })
  }, [result, picked])

  // An ambiguous ZIP has no correct delegation until the visitor picks a district.
  // Never fall back to options[0] — silently choosing is the bug this replaced.
  const shown: ZipOption | null =
    picked ?? (result && !result.ambiguous
      ? { state: result.state!, district: result.district!, senators: result.senators, house: result.house }
      : null)
  const reps: RepLite[] = shown ? [...shown.senators, ...(shown.house ? [shown.house] : [])] : []
  const needsPick = !!result && result.ambiguous && !picked
  const districtLabel = (o: ZipOption) => o.district === '0' ? `${o.state} at-large` : `${o.state}-${o.district}`
  // Scorecards and bills are public: no sign-up wall in front of browsing.
  const repHref = (id: string) => `/scorecards/${id}`

  // Latest votes on bills for whichever delegation is shown. Keyed on the ids
  // so re-renders don't refetch; a changed delegation aborts the old request.
  // Deliberately not announced: the delegation announcement already fires.
  const votesState = useRepVotes(reps.map(r => r.bioguideId))
  const latestBillHref = mostRecentBillHref(votesState)

  const resultZip = result?.zip ?? zip

  // The one live region: the visible hint blanks on success, so every outcome
  // is spoken from here.
  const status = loading ? `Looking up ZIP ${zip}…`
    : error ? error
    : needsPick && addrLoading ? 'Finding your district from your address…'
    : needsPick && addrMsg ? addrMsg
    : needsPick ? `ZIP ${resultZip} spans ${result!.options.length} districts. Choose yours below.`
    : shown ? (reps.length > 0
      ? `Your delegation for ${districtLabel(shown)}: ${reps.map(r => r.fullName).join(', ')}.`
      : `No members of Congress found for ${districtLabel(shown)}.`)
    : ''

  return (
    <section className="bg-[#0A2463] text-white">
      <div className="max-w-6xl mx-auto px-5 pt-12 pb-14 md:pt-20 md:pb-20 grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-14 items-center">

        {/* Narrow screens read top-down: headline → bill → ZIP field → subhead →
            hint/results. Wide screens put the subhead back above the form
            (explicit lg rows) with the bill in the right column. */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <p className="text-2xs sm:text-xs font-semibold uppercase tracking-[0.08em] sm:tracking-[0.14em] text-[#E8B33C] mb-4">
            Independent · nonpartisan · public record
          </p>
          {/* text-white is explicit: the global h1 rule sets ink colour, which vanished on navy. */}
          {featured ? (
            <h1 className="font-serif text-white text-[2.5rem] sm:text-6xl leading-[1.02] tracking-tight [text-wrap:balance]">
              {featured.isLaw
                ? <>Who lobbied on the <span className="text-[#C79A3E]">laws</span> Congress passed?</>
                : <>Who&apos;s behind this <span className="text-[#C79A3E]">bill</span>?</>}
            </h1>
          ) : (
            <h1 className="font-serif text-white text-[2.9rem] sm:text-6xl lg:text-7xl leading-[0.98] tracking-tight [text-wrap:balance]">
              See what <span className="text-[#C79A3E]">Congress</span> is doing.
            </h1>
          )}
        </div>

        {/* Top-aligned beside the headline; centring it across the rows left it
            floating low once the district list opened below the form. */}
        {featured && (
          <div className="min-w-0 mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-4 lg:self-start lg:pt-8">
            <FeaturedLobbying bill={featured} />
          </div>
        )}

        <div className="min-w-0 mt-6 lg:mt-8 lg:col-start-1 lg:row-start-3">
          <p role="status" className="sr-only">{status}</p>
          <form onSubmit={lookup} aria-busy={loading} className="flex gap-2 max-w-md">
            <label htmlFor="hero-zip" className="sr-only">ZIP code</label>
            <input
              id="hero-zip" ref={zipInputRef} autoComplete="postal-code"
              inputMode="numeric" maxLength={5} value={zip}
              onChange={e => onZipChange(e.target.value)}
              aria-invalid={!!error} aria-describedby="hero-zip-hint"
              placeholder="Your ZIP code"
              className="flex-1 min-w-0 min-h-[52px] px-4 rounded-lg bg-white text-[#131A2C] text-xl font-mono tracking-[0.18em] placeholder:text-base placeholder:tracking-normal placeholder:font-sans placeholder:text-[#5F6B7E] focus:outline-none focus:ring-[3px] focus:ring-[#E8B33C]"
            />
            {/* aria-disabled, not disabled: a disabled button drops focus to
                <body> in Safari/Firefox. lookup() ignores repeat submits. */}
            <button type="submit" aria-disabled={loading}
              className={`inline-flex items-center gap-2 min-h-[52px] px-6 rounded-lg bg-[#E8B33C] text-[#1A1405] font-bold hover:bg-[#F2C352] transition-colors ${loading ? 'opacity-70 cursor-wait' : ''}`}>
              {loading && <Loader2 aria-hidden="true" className="w-4 h-4 motion-safe:animate-spin" />}
              Find my reps
            </button>
          </form>
        </div>

        {/* Two lines max on a phone, so the short copy there. */}
        <p className="min-w-0 mt-4 lg:mt-5 lg:col-start-1 lg:row-start-2 text-base lg:text-lg text-[#B7C1D8] leading-relaxed max-w-md">
          <span className="lg:hidden">Your senators and House member, and how they&apos;ve voted on bills.</span>
          <span className="hidden lg:inline">
            Enter your ZIP to see your two senators and your House member, and how
            they&apos;ve voted, straight from the public record.
          </span>
        </p>

        <div className="min-w-0 lg:col-start-1 lg:row-start-4">
          {/* Announced via the status region above, so no aria-live here.
              #FFB4A8 on the navy is 8.5:1. */}
          <p id="hero-zip-hint" className={`mt-2 text-sm ${error ? 'text-[#FFB4A8]' : 'text-[#B7C1D8]'}`}>
            {error || (result ? '' : 'Just your ZIP. No sign-up needed.')}
          </p>

          {/* This ZIP spans several districts, so there is no single right
              answer — ask instead of guessing. 21.6% of ZIPs land here, and
              109 of them cross a state line, which changes the senators too. */}
          {needsPick && (
            <div className="mt-4 space-y-2 max-w-md">
              <div className="flex items-center gap-3">
                <LockGlyph className="w-10 h-10 shrink-0 text-[#F4F6FA]" />
                <p ref={optionsHeadingRef} tabIndex={-1} className="font-semibold scroll-mt-24 focus:outline-none">
                  <span className="font-mono">{resultZip}</span> covers {result!.options.length} districts
                </p>
              </div>
              <p className="text-sm text-[#B7C1D8]">
                {result!.crossState
                  ? 'It spans districts in more than one state, so your senators depend on which side you live on. Pick the district on your voter card.'
                  : 'Pick the one on your voter card; we won’t guess.'}
              </p>
              {result!.options.map((o, i) => (
                <button key={`${o.state}-${o.district}`} type="button" onClick={() => pickDistrict(o)}
                  ref={i === 0 ? firstOptionRef : undefined}
                  className="w-full flex items-center gap-3 min-h-[52px] px-4 rounded-lg bg-[#132E73] border border-white/25 hover:border-[#E8B33C] transition-colors text-left">
                  <span className="font-mono text-sm min-w-[56px]">{districtLabel(o)}</span>
                  <span className="flex-1 min-w-0 text-sm text-[#B7C1D8] truncate">
                    {o.house ? o.house.fullName : 'House seat unmatched'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ))}

              {/* Don't know your district? Resolve it from a street address via
                  the Census geocoder, then pick it exactly as a click would. */}
              {/* Wrapping row with a gap: the two links ran together on one line. */}
              <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
                {!addrOpen ? (
                  <button type="button" onClick={() => { setAddrOpen(true); setAddrMsg('') }}
                    aria-expanded={false} aria-controls="hero-addr-panel"
                    className="min-h-[44px] text-sm font-medium text-[#E8B33C] hover:underline">
                    Not sure which? Use your street address
                  </button>
                ) : (
                  <form id="hero-addr-panel" onSubmit={findByAddress} aria-busy={addrLoading}
                    className="rounded-lg border border-white/20 p-3 space-y-2">
                    <label htmlFor="hero-street" className="block text-sm font-semibold">Street address</label>
                    <div className="flex gap-2">
                      <input
                        id="hero-street" ref={streetRef} autoComplete="street-address"
                        maxLength={200} value={street}
                        onChange={e => { setStreet(e.target.value); if (addrMsg) setAddrMsg('') }}
                        aria-invalid={!!addrMsg} aria-describedby="hero-street-hint"
                        placeholder="e.g. 601 Broad St"
                        className="flex-1 min-w-0 min-h-[48px] px-3 rounded-lg bg-white text-[#131A2C] placeholder:text-[#5F6B7E] focus:outline-none focus:ring-[3px] focus:ring-[#E8B33C]"
                      />
                      <button type="submit" aria-disabled={addrLoading}
                        className={`inline-flex items-center gap-2 min-h-[48px] px-4 rounded-lg bg-[#E8B33C] text-[#1A1405] font-bold text-sm hover:bg-[#F2C352] transition-colors ${addrLoading ? 'opacity-70 cursor-wait' : ''}`}>
                        {addrLoading && <Loader2 aria-hidden="true" className="w-4 h-4 motion-safe:animate-spin" />}
                        Find my district
                      </button>
                    </div>
                    {/* Announced via the status region, so no aria-live here. */}
                    <p id="hero-street-hint" className={`text-xs ${addrMsg ? 'text-[#FFB4A8]' : 'text-[#B7C1D8]'}`}>
                      {addrMsg || `ZIP ${result!.zip ?? zip}. Used once to find your district, never stored.`}
                    </p>
                  </form>
                )}
                <a href="https://www.house.gov/representatives/find-your-representative"
                  target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center min-h-[44px] text-sm text-[#B7C1D8] underline hover:text-white">
                  Or look it up on house.gov<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>

              {/* Cross-state ZIP: both pairs are genuinely possible, so show
                  both LABELLED rather than picking a state or showing none. */}
              {result!.crossState && result!.senatorsByState?.length > 0 && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {result!.senatorsByState.map(group => (
                    <div key={group.state} className="rounded-lg border border-white/20 px-3 py-2.5 text-sm">
                      <p className="font-mono text-2xs tracking-wider text-[#B7C1D8] mb-1">IF {group.state}</p>
                      {group.senators.map(s => <p key={s.bioguideId}>{s.fullName}</p>)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Full width under both columns: three members side by side on wide
            screens. */}
        <div className="min-w-0 lg:col-span-2 lg:row-start-5">
          {reps.length > 0 && shown && (
            <div className="mt-4 lg:mt-10 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#B7C1D8] flex items-center gap-2">
                <LockGlyph className="w-10 h-10 shrink-0 mr-1 text-[#F4F6FA]" />
                <span ref={delegationHeadingRef} tabIndex={-1} role="heading" aria-level={2} className="scroll-mt-24 focus:outline-none">
                  Your delegation · {districtLabel(shown)}
                </span>
                {picked && (
                  <button type="button" onClick={() => pickDistrict(null)}
                    className="normal-case tracking-normal font-medium text-[#E8B33C] hover:underline min-h-[44px]">
                    change district
                  </button>
                )}
              </p>
              <p className="text-2xs text-[#B7C1D8]">
                Latest votes on bills · House Clerk / senate.gov
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
              {reps.map(rep => {
                const role = shown.house?.bioguideId === rep.bioguideId
                  ? `House · ${districtLabel(shown)}` : `Senate · ${shown.state}`
                return (
                  <div key={rep.bioguideId} className="rounded-lg bg-white/[0.06] border border-white/15">
                    <Link href={repHref(rep.bioguideId)}
                      className="flex items-center gap-3 p-3 rounded-lg hover:bg-white/[0.04] transition-colors group">
                      <RepAvatar bioguideId={rep.bioguideId} fullName={rep.fullName} party={rep.party} size="md" />
                      <span className="flex-1 min-w-0">
                        <span className="block font-medium truncate">{rep.fullName}</span>
                        <span className="block text-xs text-[#B7C1D8]">{role}</span>
                      </span>
                      <span className="text-xs text-[#E8B33C] font-semibold flex items-center gap-1">
                        See votes <ArrowRight className="w-3 h-3" />
                      </span>
                    </Link>
                    <div className="px-3 pb-1 border-t border-white/10">
                      <RepVoteList state={votesState} bioguideId={rep.bioguideId} fullName={rep.fullName} tone="dark" />
                    </div>
                  </div>
                )
              })}
              </div>
              {latestBillHref && (
                <Link href={latestBillHref}
                  className="inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-[#E8B33C] hover:underline">
                  Vote on these bills yourself <ArrowRight className="w-4 h-4" />
                </Link>
              )}
              {resultZip && (
                <div className="max-w-2xl pt-2">
                  <DigestSignup tone="dark" zip={resultZip} state={shown.state} district={shown.district} />
                </div>
              )}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#B7C1D8]">
            {billCount > 0 && <span><span className="font-semibold text-white tabular-nums">{billCount.toLocaleString()}</span> bills tracked · Congress.gov</span>}
            <Link href="/bills" className="inline-flex items-center gap-1 min-h-[44px] font-semibold text-white hover:text-[#E8B33C] transition-colors">
              Browse bills <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

      </div>
    </section>
  )
}
