'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@clerk/nextjs'
import { geoAlbersUsa, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { MapPin, Sparkles, Loader2, Info, Quote } from 'lucide-react'
import { tierOf, type ImpactTier, type TieredImpact } from '@/lib/data/state-impact-weights'

const FIPS_TO_STATE: Record<string, string> = {
  '01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT',
  '10':'DE','11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL',
  '18':'IN','19':'IA','20':'KS','21':'KY','22':'LA','23':'ME','24':'MD',
  '25':'MA','26':'MI','27':'MN','28':'MS','29':'MO','30':'MT','31':'NE',
  '32':'NV','33':'NH','34':'NJ','35':'NM','36':'NY','37':'NC','38':'ND',
  '39':'OH','40':'OK','41':'OR','42':'PA','44':'RI','45':'SC','46':'SD',
  '47':'TN','48':'TX','49':'UT','50':'VT','51':'VA','53':'WA','54':'WV',
  '55':'WI','56':'WY',
}

const STATE_NAMES: Record<string, string> = {
  AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',
  CO:'Colorado',CT:'Connecticut',DC:'Washington D.C.',DE:'Delaware',
  FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',
  IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',
  MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',
  MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',
  NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',
  ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',
  RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',
  TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',
  WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',
}

const WIDTH = 960
const HEIGHT = 600
const TOPO_URL = 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json'

type ImpactScore = TieredImpact

interface StateFeature extends Feature<Geometry, { name?: string }> {
  id: string
}

interface Props {
  billId: string
  /** The signed-in viewer's state, for the "your state" line. */
  userState?: string | null
}

// Three categories, not a ramp: a gradient would imply magnitudes the analysis
// doesn't have. Every colour is paired with a text label (legend, list, title)
// so colour never carries the meaning alone.
const TIER_STYLE: Record<ImpactTier, { fill: string; label: string; chip: string }> = {
  named:  { fill: '#C2410C', label: 'Named in the bill', chip: 'bg-orange-100 text-orange-800 border-orange-300' },
  sector: { fill: '#FDBA74', label: 'Possible sector exposure', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  none:   { fill: '#E2E8F0', label: 'No state-specific provision', chip: 'bg-[--surface-secondary] text-[--text-secondary] border-[--border]' },
}

export default function BillImpactMap({ billId, userState = null }: Props) {
  const router = useRouter()
  const [features, setFeatures] = useState<StateFeature[] | null>(null)
  const [impacts, setImpacts] = useState<Record<string, ImpactScore> | null>(null)
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  // Congress hasn't published the bill's text or a summary, so there's nothing to map from.
  const [noSource, setNoSource] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)

  // Anyone can generate a missing map. Signed in it starts on page load;
  // signed out it waits for a click (the POST rate-limits signed-out use and
  // never regenerates a stored map). authBlocked covers an endpoint that
  // refuses with 401/404.
  const { isLoaded, isSignedIn } = useAuth()
  const [authBlocked, setAuthBlocked] = useState(false)
  const canGenerate = !authBlocked

  // Load impacts + map data in parallel
  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch(`/api/bills/${billId}/state-impact`).then(r => r.ok ? r.json() : null),
      fetch(TOPO_URL).then(r => r.ok ? r.json() : Promise.reject()),
    ])
      .then(([impactData, topo]) => {
        if (cancelled) return
        if (impactData?.stateImpacts) {
          setImpacts(impactData.stateImpacts)
          setGeneratedAt(impactData.generatedAt ?? null)
        }
        const geo = feature(topo, topo.objects.states) as unknown as FeatureCollection<Geometry, { name?: string }>
        setFeatures(geo.features as StateFeature[])
      })
      .catch(() => !cancelled && setError('Could not load map data'))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [billId])

  // Auto-generate impacts on first view (signed-in only) when none exist yet:
  // one Claude call that reads the bill's text and official summary.
  // Waits for Clerk to confirm a session, so a signed-out page load (or a
  // crawler) never starts one. If Clerk never loads, the manual Generate
  // button below still works.
  const triggeredRef = useRef(false)
  useEffect(() => {
    if (loading || impacts || generating || triggeredRef.current || !canGenerate || !(isLoaded && isSignedIn)) return
    triggeredRef.current = true
    handleGenerate()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, impacts, generating, canGenerate, isLoaded, isSignedIn])

  const paths = useMemo(() => {
    if (!features) return [] as Array<{ code: string; d: string }>
    const projection = geoAlbersUsa().fitSize([WIDTH, HEIGHT], { type: 'FeatureCollection', features } as FeatureCollection)
    const pathGen = geoPath(projection)
    const out: Array<{ code: string; d: string }> = []
    for (const f of features) {
      const code = FIPS_TO_STATE[String(f.id).padStart(2, '0')]
      if (!code) continue
      const d = pathGen(f as any)
      if (d) out.push({ code, d })
    }
    return out
  }, [features])

  async function handleGenerate() {
    setGenerating(true)
    setError('')
    try {
      const res = await fetch(`/api/bills/${billId}/state-impact`, { method: 'POST' })
      // 401 from the route's own check, 404 from the middleware's auth wall.
      if (res.status === 401 || res.status === 404) { setAuthBlocked(true); return }
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to generate')
      if (json.noSource) { setNoSource(true); return }
      setImpacts(json.stateImpacts)
      setGeneratedAt(json.generatedAt ?? null)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setGenerating(false)
    }
  }

  // States the bill reaches specifically, by tier. Most bills have none.
  const grouped = useMemo(() => {
    const named: Array<{ code: string } & ImpactScore> = []
    const sector: Array<{ code: string } & ImpactScore> = []
    for (const [code, v] of Object.entries(impacts ?? {})) {
      const tier = tierOf(v)
      if (tier === 'named') named.push({ code, ...v, tier })
      else if (tier === 'sector') sector.push({ code, ...v, tier })
    }
    const byName = (x: { code: string }, y: { code: string }) => (STATE_NAMES[x.code] ?? x.code).localeCompare(STATE_NAMES[y.code] ?? y.code)
    return { named: named.sort(byName), sector: sector.sort(byName) }
  }, [impacts])
  const anySpecific = grouped.named.length + grouped.sector.length > 0
  const mine = userState && impacts?.[userState] ? { ...impacts[userState], tier: tierOf(impacts[userState]) } : null

  const activeImpact = hovered && impacts ? impacts[hovered] : null

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[--border] flex items-center gap-2">
        <MapPin className="w-4 h-4 text-orange-500" />
        <h3 className="font-display text-sm font-bold text-[--text] flex-1">Impact by state</h3>
        {impacts && (
          <span className="badge bg-[--surface-secondary] text-[--text-muted] border border-[--border] text-2xs">
            AI, checked against bill text
          </span>
        )}
      </div>

      <div className="p-4">
        {loading || generating ? (
          /* Initial load OR auto-generating impact data */
          <div className="py-10 flex flex-col items-center justify-center text-center px-4">
            <Loader2 className="w-6 h-6 text-orange-500 animate-spin mb-2" />
            <p className="text-xs font-semibold text-[--text] mb-0.5">
              {generating ? 'Analyzing impact by state…' : 'Loading map…'}
            </p>
            {generating && (
              <p className="text-2xs text-[--text-muted] max-w-xs">
                Mapping which states this bill affects most.
              </p>
            )}
          </div>
        ) : error ? (
          <div className="text-center py-6">
            <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg mb-3">{error}</p>
            <button onClick={handleGenerate} className="btn-secondary text-xs px-3 py-1.5">
              <Sparkles className="w-3 h-3" /> Try again
            </button>
          </div>
        ) : !impacts && noSource ? (
          <div className="text-center py-6">
            <Sparkles className="w-6 h-6 text-orange-500 mx-auto mb-3 opacity-60" />
            <p className="text-sm font-semibold text-[--text] mb-1">No impact analysis yet</p>
            <p className="text-xs text-[--text-muted] max-w-xs mx-auto">
              The map is estimated from the bill&apos;s text, and Congress hasn&apos;t published it yet.
            </p>
          </div>
        ) : !impacts && !canGenerate ? (
          /* The endpoint refused (an older deployment): say so plainly, no error. */
          <div className="text-center py-6">
            <Sparkles className="w-6 h-6 text-orange-500 mx-auto mb-3 opacity-60" />
            <p className="text-sm font-semibold text-[--text] mb-1">No impact analysis yet</p>
            <p className="text-xs text-[--text-muted] mb-4 max-w-xs mx-auto">
              This bill&apos;s per-state impact estimate hasn&apos;t been generated.
            </p>
            <Link
              href={`/sign-in?redirect_url=${encodeURIComponent(`/bills/${billId}`)}`}
              className="btn-primary text-xs px-4 py-2"
            >
              Sign in to generate it
            </Link>
          </div>
        ) : !impacts && isLoaded && !isSignedIn ? (
          /* Signed out, no stored analysis: generate on request, not on page
             load, so crawlers rendering the page don't each start a Claude call. */
          <div className="text-center py-6">
            <Sparkles className="w-6 h-6 text-orange-500 mx-auto mb-3 opacity-60" />
            <p className="text-sm font-semibold text-[--text] mb-1">No impact analysis yet</p>
            <p className="text-xs text-[--text-muted] mb-4 max-w-xs mx-auto">
              Map which states this bill names or affects, estimated by AI from the bill&apos;s text.
            </p>
            <button onClick={handleGenerate} className="btn-primary text-xs px-4 py-2">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" /> Generate impact map
              </span>
            </button>
          </div>
        ) : !impacts ? (
          /* Fallback — auto-trigger hasn't fired yet (effect race) */
          <div className="text-center py-6">
            <Sparkles className="w-6 h-6 text-orange-500 mx-auto mb-3 opacity-60" />
            <p className="text-sm font-semibold text-[--text] mb-1">Preparing impact analysis</p>
            <p className="text-xs text-[--text-muted] mb-4 max-w-xs mx-auto">
              Per-state impact estimate, generated by AI from the bill&apos;s text.
            </p>
            <button
              onClick={handleGenerate}
              className="btn-primary text-xs px-4 py-2"
            >
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" /> Generate analysis
              </span>
            </button>
          </div>
        ) : (
          <>
            {/* Your state first: the question a visitor actually has. */}
            {mine && userState && (
              <div className="mb-4 rounded-lg border border-[--border] p-3">
                <p className="text-2xs font-semibold text-[--text-muted] uppercase tracking-wider mb-1.5">Your state</p>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="text-sm font-bold text-[--text]">{STATE_NAMES[userState] ?? userState}</span>
                  <span className={`badge border text-2xs ${TIER_STYLE[mine.tier].chip}`}>{TIER_STYLE[mine.tier].label}</span>
                </div>
                <p className="text-xs text-[--text-secondary] leading-snug">
                  {mine.tier === 'none'
                    ? 'This bill doesn’t single out your state. Its nationwide provisions still apply here.'
                    : mine.reason}
                </p>
                {mine.quote && <BillQuote text={mine.quote} />}
              </div>
            )}

            {!anySpecific ? (
              <div className="text-center py-4 px-2">
                <p className="text-sm font-semibold text-[--text] mb-1">No state-specific provisions found</p>
                <p className="text-xs text-[--text-muted] max-w-xs mx-auto">
                  This bill applies the same way nationwide. That doesn&apos;t mean it has no effect on any state.
                </p>
              </div>
            ) : (
              <>
                <svg
                  viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                  className="w-full h-auto"
                  style={{ maxHeight: 320 }}
                  role="img"
                  aria-label={`Map of states this bill reaches. Named in the bill: ${grouped.named.map(s => STATE_NAMES[s.code]).join(', ') || 'none'}. Possible sector exposure: ${grouped.sector.map(s => STATE_NAMES[s.code]).join(', ') || 'none'}.`}
                >
                  {paths.map(({ code, d }) => {
                    const impact = impacts[code]
                    const tier = impact ? tierOf(impact) : null
                    const isHovered = hovered === code
                    return (
                      <path
                        key={code}
                        d={d}
                        fill={tier ? TIER_STYLE[tier].fill : 'var(--surface-tertiary)'}
                        stroke={code === userState ? 'var(--text)' : 'var(--surface)'}
                        strokeWidth={isHovered || code === userState ? 1.5 : 0.5}
                        onMouseEnter={() => setHovered(code)}
                        onMouseLeave={() => setHovered(null)}
                        onClick={() => router.push(`/states/${code}`)}
                        style={{ cursor: 'pointer', transition: 'stroke-width 100ms' }}
                      >
                        <title>
                          {STATE_NAMES[code]}: {tier ? `${TIER_STYLE[tier].label}${tier !== 'none' ? ` — ${impact.reason}` : ''}` : 'No data'}
                        </title>
                      </path>
                    )
                  })}
                </svg>

                <div className="min-h-[36px] mt-1 text-center px-2">
                  {activeImpact ? (
                    <p className="text-xs">
                      <span className="font-bold text-[--text]">{STATE_NAMES[hovered!]}</span>
                      <span className="text-[--text-muted]"> · </span>
                      <span className="font-semibold text-[--text-secondary]">{TIER_STYLE[tierOf(activeImpact)].label}</span>
                      {tierOf(activeImpact) !== 'none' && (
                        <span className="text-[--text-muted] block mt-0.5 leading-tight">{activeImpact.reason}</span>
                      )}
                    </p>
                  ) : (
                    <p className="text-2xs text-[--text-muted] flex items-center justify-center gap-1">
                      <Info className="w-3 h-3" /> Hover a state, or see the list below
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-center gap-3 flex-wrap mt-1 text-2xs text-[--text-muted]">
                  {(['named', 'sector', 'none'] as const).map(t => (
                    <span key={t} className="flex items-center gap-1">
                      <span className="inline-block w-2.5 h-2.5 rounded-sm border border-[--border]" style={{ background: TIER_STYLE[t].fill }} />
                      {TIER_STYLE[t].label}
                    </span>
                  ))}
                </div>

                {grouped.named.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-[--border]">
                    <p className="text-2xs font-semibold text-[--text-muted] uppercase tracking-wider mb-2">Named in the bill</p>
                    <ul className="space-y-2.5">
                      {grouped.named.map(s => (
                        <li key={s.code}>
                          <Link href={`/states/${s.code}`} className="text-xs font-bold text-[--text] hover:text-[--accent]">{STATE_NAMES[s.code]}</Link>
                          <p className="text-xs text-[--text-secondary] leading-snug">{s.reason}</p>
                          {s.quote && <BillQuote text={s.quote} />}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {grouped.sector.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-[--border]">
                    <p className="text-2xs font-semibold text-[--text-muted] uppercase tracking-wider">Possible sector exposure</p>
                    <p className="text-2xs text-[--text-muted] mb-2">
                      Inferred, not stated in the bill: a provision reaches a sector that public data (USDA, EIA, BLM, Census, BLS) shows is large in these states.
                    </p>
                    <ul className="space-y-1.5">
                      {grouped.sector.map(s => (
                        <li key={s.code} className="text-xs leading-snug">
                          <Link href={`/states/${s.code}`} className="font-bold text-[--text] hover:text-[--accent]">{STATE_NAMES[s.code]}</Link>
                          <span className="text-[--text-secondary]"> — {s.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            <p className="text-2xs text-[--text-muted] text-center mt-3">
              Generated by AI from the bill&apos;s text. Named states are kept only when the quoted words appear in the bill.
            </p>
            {generatedAt && (
              <p className="text-2xs text-[--text-muted] text-center mt-3">
                Analysis generated {new Date(generatedAt).toLocaleDateString()}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function BillQuote({ text }: { text: string }) {
  return (
    <blockquote className="mt-1 flex gap-1.5 text-2xs text-[--text-muted] italic leading-snug">
      <Quote className="w-3 h-3 shrink-0 mt-0.5 opacity-60" aria-hidden />
      <span>&ldquo;{text}&rdquo;</span>
    </blockquote>
  )
}
