import { auth } from '@clerk/nextjs/server'
import { BillService } from '@/lib/services/billService'
import prisma from '@/lib/prisma'
import Link from 'next/link'
import { ChevronRight, ChevronDown, FileText, Calendar, Vote as VoteIcon, MapPin, Users, Sparkles } from 'lucide-react'
import { billTldr } from '@/lib/data/billTldr'
import { foldAppointments } from '@/lib/data/appointments'
import { plainAction, committeeShort } from '@/lib/utils/latestAction'
import BillFilters from '@/components/bills/BillFilters'
import BillTypeBadge from '@/components/bills/BillTypeBadge'
import { getStateImpact, impactBadgeLabel, ALL_STATES } from '@/lib/data/state-impact-weights'
import { displayStatusLabel, congressForDate } from '@/lib/bill-status'
import { lobbyingRegistrationsLabel } from '@/lib/data/lobbyingLabel'
import { billPath } from '@/lib/data/billSlug'
import { intParam } from '@/lib/utils/params'

// The root layout's template appends "| Democracy Unlocked".
export const metadata = { title: 'Bills' }

// Per-policy-area accent palette — used for section headers in the grouped view
// 6 semantic color groups instead of 18 one-offs — reduces badge noise on list pages
const SECURITY  = { color: 'text-red-700',     bg: 'bg-red-50',     border: 'border-red-200' }
const ECONOMY   = { color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' }
const SOCIETY   = { color: 'text-purple-700',  bg: 'bg-purple-50',  border: 'border-purple-200' }
const ENVIRO    = { color: 'text-green-700',   bg: 'bg-green-50',   border: 'border-green-200' }
const GOV       = { color: 'text-indigo-700',  bg: 'bg-indigo-50',  border: 'border-indigo-200' }
const TRANSIT   = { color: 'text-blue-700',    bg: 'bg-blue-50',    border: 'border-blue-200' }

const AREA_COLORS: Record<string, { color: string; bg: string; border: string }> = {
  'Armed Forces and National Security':       SECURITY,
  'Crime and Law Enforcement':                SECURITY,
  'Immigration':                              SECURITY,
  'Commerce':                                 ECONOMY,
  'Economics and Public Finance':             ECONOMY,
  'Finance and Financial Sector':             ECONOMY,
  'Foreign Trade and International Finance':  ECONOMY,
  'Housing and Community Development':        ECONOMY,
  'Labor and Employment':                     ECONOMY,
  'Taxation':                                 ECONOMY,
  'Education':                                SOCIETY,
  'Health':                                   SOCIETY,
  'Social Welfare':                           SOCIETY,
  'Energy':                                   ENVIRO,
  'Environmental Protection':                 ENVIRO,
  'Public Lands and Natural Resources':       ENVIRO,
  'Government Operations and Politics':       GOV,
  'International Affairs':                    GOV,
  'Science, Technology, Communications':      GOV,
  'Transportation and Public Works':          TRANSIT,
}
const DEFAULT_AREA_COLOR = { color: 'text-gray-700', bg: 'bg-gray-50', border: 'border-gray-200' }


// ── Bill row (shared by flat + grouped views) ────────────────────────────────
// A two-line row, not a card: the old cards were 113px tall for one line of
// title, so a desktop screen showed four bills. The headline is the AI one-liner
// when there is one (official titles are often legal boilerplate), marked as
// AI-written, with the official title on the second line.

function fmtDay(d: Date | string | null | undefined): string {
  if (!d) return ''
  const dt = new Date(d)
  return isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function BillRow({ bill, userState, showPolicyBadge = true }: {
  bill: any
  userState: string | null
  showPolicyBadge?: boolean
}) {
  // An unpassed bill from an ended Congress shows "Expired", not its last stage.
  const st = displayStatusLabel(bill.status, bill.congress)
  const stateImpact = getStateImpact(bill.stateImpacts, userState)
  const official = bill.shortTitle || bill.title
  const tldr = billTldr(bill.aiSummary)
  const where = bill.status === 'in_committee' && !st.expired ? committeeShort(bill.latestActionText) : null

  return (
    <Link href={billPath(bill)} className="group flex items-center gap-3 px-4 sm:px-5 py-2.5 hover:bg-[--surface-secondary] transition-colors">
      <div className="flex-1 min-w-0">
        <h2 className="font-sans text-sm font-semibold text-[--text] group-hover:text-[--accent] transition-colors leading-snug line-clamp-2">
          {tldr && (
            <Sparkles className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-[--gold-text]" aria-label="Summary written by AI" />
          )}
          {tldr ?? official}
        </h2>
        <div className="flex items-center gap-1.5 mt-1 text-xs text-[--text-muted] min-w-0">
          <BillTypeBadge billType={bill.billType} billNumber={bill.billNumber} />
          {/* "In House Judiciary" says more than "In Committee" (the stage of
              ~8 in 10 bills). Rule-based from the latest action; the full
              sentence is the tooltip. Falls back to the stage badge. */}
          {where ? (
            <span className={`badge border min-w-0 ${st.cls} normal-case`} title={plainAction(bill.latestActionText) ?? undefined}>
              <span className="truncate">In {where}</span>
            </span>
          ) : (
            <span className={`badge border shrink-0 ${st.cls}`}>{st.label}</span>
          )}
          {showPolicyBadge && bill.policyArea && (
            <span className="hidden md:inline shrink-0">{bill.policyArea} ·</span>
          )}
          {/* Only a state the bill's text names gets a flat claim ("Names GA");
              sector exposure is inferred from public data, so it's hedged. The
              stored reason is the tooltip, so a reader can judge it. */}
          {stateImpact?.notable && userState && (
            <span title={stateImpact.reason || undefined} className="flex items-center gap-0.5 shrink-0 text-[--text-secondary]">
              <MapPin className="w-3 h-3" /> {impactBadgeLabel(stateImpact.tier, userState)} ·
            </span>
          )}
          {/* basis-0: the official title only gets the space left over, so the
              committee badge isn't cut to "In 3 Hou…" to make room for it. */}
          <span className="truncate min-w-0 flex-1 basis-0">{tldr ? official : ''}</span>
          <span className="shrink-0 ml-auto pl-2 hidden sm:flex items-center gap-3">
            {/* Hidden at 0: a column of "0 votes" made the site look empty. */}
            {(bill._count?.votes ?? 0) > 0 && (
              <span className="flex items-center gap-1"><VoteIcon className="w-3 h-3" />{bill._count.votes}</span>
            )}
            {bill.lobbyingFirmCount > 0 && (
              <span className="flex items-center gap-1" title={lobbyingRegistrationsLabel(bill.lobbyingFirmCount, bill.lobbyingCountPartial)}>
                <Users className="w-3 h-3" />{bill.lobbyingFirmCount}
              </span>
            )}
            <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{fmtDay(bill.introducedDate)}</span>
          </span>
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-[--text-muted] group-hover:text-[--accent] transition-colors shrink-0" />
    </Link>
  )
}

/** One card of BillRows, with this page's appointment resolutions folded into one expandable row. */
function BillList({ bills, userState, showPolicyBadge = true }: {
  bills: any[]
  userState: string | null
  showPolicyBadge?: boolean
}) {
  return (
    <div className="card !p-0 divide-y divide-[--border] overflow-hidden">
      {foldAppointments(bills).map(item => item.kind === 'bill' ? (
        <BillRow key={item.bill.id} bill={item.bill} userState={userState} showPolicyBadge={showPolicyBadge} />
      ) : (
        <details key={`appts-${item.bills[0].id}`} className="group/appts">
          <summary className="flex items-center gap-3 px-4 sm:px-5 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-[--surface-secondary] transition-colors">
            <div className="flex-1 min-w-0">
              <h2 className="font-sans text-sm font-semibold text-[--text] leading-snug">
                {item.bills.length} {item.label}
              </h2>
              <p className="mt-1 text-xs text-[--text-muted]">
                Joint resolutions naming people to the board, grouped so they don&apos;t fill the list.{' '}
                <span className="text-[--accent] font-semibold group-open/appts:hidden">Show them</span>
                <span className="text-[--accent] font-semibold hidden group-open/appts:inline">Hide them</span>
              </p>
            </div>
            <ChevronDown className="w-4 h-4 text-[--text-muted] shrink-0 transition-transform group-open/appts:rotate-180" />
          </summary>
          <div className="divide-y divide-[--border] border-t border-[--border] bg-[--surface-secondary]">
            {item.bills.map((bill: any) => (
              <BillRow key={bill.id} bill={bill} userState={userState} showPolicyBadge={showPolicyBadge} />
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

type QuickFilter = 'all' | 'affects_state' | 'most_voted' | 'moving' | 'by_topic' | 'most_lobbied'

function getQuickFilter(params: {
  affectsState?: string; groupBy?: string; sort?: string; recent?: string
}): QuickFilter {
  if (params.groupBy === 'policy') return 'by_topic'
  if (params.affectsState === '1') return 'affects_state'
  if (params.sort === 'most_voted') return 'most_voted'
  if (params.sort === 'most_lobbied') return 'most_lobbied'
  if (params.recent === '1') return 'moving'
  return 'all'
}

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string; search?: string; status?: string; stage?: string; year?: string;
    policyArea?: string; affectsState?: string; votedInState?: string; voted?: string;
    groupBy?: string; sort?: string; recent?: string; ceremonial?: string; state?: string;
  }>
}) {
  // Public (search engines, links from the landing page and search). Signed in
  // adds the personal filters; signed out, the list is the same without them.
  const { userId } = await auth()

  const params = await searchParams
  const page = intParam(params.page, { def: 1, max: 5000 })
  const limit = 20
  const offset = (page - 1) * limit
  const groupByPolicy = params.groupBy === 'policy'

  const userRow = userId
    ? await prisma.user.findUnique({ where: { clerkId: userId }, select: { id: true, state: true } })
    : null
  // The state filters work signed out too: a visitor picks a state, carried in
  // the URL (?state=GA) so a filtered list can be shared. A saved account
  // state takes precedence.
  const pickedState = params.state && ALL_STATES.includes(params.state.toUpperCase()) ? params.state.toUpperCase() : null
  const userState = userRow?.state ?? pickedState
  const userInternalId = userRow?.id ?? null

  const affectsState     = params.affectsState === '1' && userState ? userState : undefined
  const votedInState     = params.votedInState === '1' && userState ? userState : undefined
  const votedByUserId    = params.voted === 'yes' && userInternalId ? userInternalId : undefined
  const notVotedByUserId = params.voted === 'no'  && userInternalId ? userInternalId : undefined
  const sortParam        = (params.sort === 'most_voted' || params.sort === 'recent_action' || params.sort === 'most_lobbied') ? params.sort : undefined
  const recentAction     = params.recent === '1'

  // In grouped view we fetch a larger window (no pagination) so we can render
  // every section in one shot. Cap at 500 so a wide-open query doesn't blow up.
  const fetchLimit  = groupByPolicy ? 500 : limit
  const fetchOffset = groupByPolicy ? 0    : offset

  // The Congress in session, from the date. It used to be the most common
  // value in the table, which would keep saying "119th" for months after the
  // 120th is sworn in (Jan 3, 2027).
  const currentCongress = String(congressForDate())

  const includeCeremonial = params.ceremonial === '1'
  const [{ bills, total, ceremonialHidden }, policyAreas] = await Promise.all([
    BillService.getBills({
      search: params.search, status: params.status, stage: params.stage, year: params.year,
      policyArea: params.policyArea,
      affectsState, votedInState, votedByUserId, notVotedByUserId,
      sort: sortParam, recentAction, includeCeremonial,
      limit: fetchLimit, offset: fetchOffset,
    }),
    BillService.getPolicyAreas(),
  ])

  const totalPages = Math.ceil(total / limit)

  function buildQuery(p: number) {
    const q = new URLSearchParams()
    q.set('page', String(p))
    if (params.search)       q.set('search', params.search)
    if (params.status)       q.set('status', params.status)
    if (params.stage)        q.set('stage', params.stage)
    if (params.year)         q.set('year', params.year)
    if (params.policyArea)   q.set('policyArea', params.policyArea)
    if (params.affectsState) q.set('affectsState', params.affectsState)
    if (params.votedInState) q.set('votedInState', params.votedInState)
    if (params.voted)        q.set('voted', params.voted)
    if (params.groupBy)      q.set('groupBy', params.groupBy)
    if (params.sort)         q.set('sort', params.sort)
    if (params.recent)       q.set('recent', params.recent)
    if (pickedState)         q.set('state', pickedState)
    if (includeCeremonial)   q.set('ceremonial', '1')
    return q.toString()
  }

  // Same filters, ceremonial on or off, back to page 1.
  function ceremonialToggleQuery(on: boolean): string {
    const q = new URLSearchParams(buildQuery(1))
    q.delete('page')
    if (on) q.set('ceremonial', '1'); else q.delete('ceremonial')
    return q.toString()
  }

  const quickFilter = getQuickFilter(params)

  function quickFilterHref(filter: QuickFilter): string {
    const q = new URLSearchParams()
    if (params.search)       q.set('search', params.search)
    if (params.status)       q.set('status', params.status)
    if (params.stage)        q.set('stage', params.stage)
    if (params.year)         q.set('year', params.year)
    if (params.policyArea)   q.set('policyArea', params.policyArea)
    if (filter === 'affects_state') q.set('affectsState', '1')
    if (filter === 'most_voted')    q.set('sort', 'most_voted')
    if (filter === 'most_lobbied')  q.set('sort', 'most_lobbied')
    if (filter === 'moving')        q.set('recent', '1')
    if (filter === 'by_topic')      q.set('groupBy', 'policy')
    if (pickedState)                q.set('state', pickedState)
    if (includeCeremonial)          q.set('ceremonial', '1')
    return `/bills?${q.toString()}`
  }

  const hasAnyFilter = Boolean(
    params.search || params.status || params.stage || params.year || params.policyArea ||
    params.affectsState || params.votedInState || params.voted
  )

  // ── Group bills by policy area for the grouped view ────────────────────────
  const grouped = groupByPolicy
    ? (() => {
        const map = new Map<string, { bills: any[]; votes: number; enacted: number }>()
        for (const b of bills) {
          const key = b.policyArea || 'Uncategorized'
          const entry = map.get(key) ?? { bills: [], votes: 0, enacted: 0 }
          entry.bills.push(b)
          entry.votes += b._count?.votes || 0
          if (b.status === 'enacted') entry.enacted++
          map.set(key, entry)
        }
        // Sort sections by bill count, descending
        return Array.from(map.entries())
          .map(([name, data]) => ({ name, ...data }))
          .sort((a, b) => b.bills.length - a.bills.length)
      })()
    : null

  return (
    <div className="max-w-5xl mx-auto">
      {/* Count, ceremonial note and title on two lines (was four rows plus a
          List / By policy area toggle that duplicated the "By topic" pill). */}
      <div className="mb-4">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[--text]">Bills</h1>
        <p className="text-sm text-[--text-secondary] mt-1">
          {total.toLocaleString()} bill{total !== 1 ? 's' : ''} · the {currentCongress}th Congress is in session
          {groupByPolicy && grouped && <> · {grouped.length} polic{grouped.length === 1 ? 'y area' : 'y areas'}</>}
          {ceremonialHidden > 0 ? (
            <span className="text-[--text-muted]" title="Awareness months, honors and anniversaries: resolutions that carry no policy.">
              {' '}· {ceremonialHidden.toLocaleString()} ceremonial resolution{ceremonialHidden !== 1 ? 's' : ''} hidden (
              <Link href={`/bills?${ceremonialToggleQuery(true)}`} className="underline hover:text-[--text]">show</Link>)
            </span>
          ) : includeCeremonial && !params.search ? (
            <span className="text-[--text-muted]">
              {' '}· including ceremonial resolutions (
              <Link href={`/bills?${ceremonialToggleQuery(false)}`} className="underline hover:text-[--text]">hide</Link>)
            </span>
          ) : null}
        </p>
      </div>

      <BillFilters policyAreas={policyAreas} userState={userState} stateFromAccount={!!userRow?.state} signedIn={!!userId} extraActive={params.stage ? 1 : 0}>
        {/* Legislative stage — the split that matters most to a reader. Most bills
            never leave committee, so "introduced" and "passed the House" sitting
            in one undifferentiated list hides the real signal. */}
        <div className="flex gap-2 flex-wrap" role="group" aria-label="Filter by legislative stage">
          {([
            { id: '',        label: 'All stages' },
            { id: 'pending', label: 'Not yet passed' },
            { id: 'passed',  label: 'Passed a chamber' },
            { id: 'law',     label: 'Signed into law' },
            { id: 'failed',  label: 'Failed' },
            { id: 'expired', label: 'Expired' },
          ]).map(t => {
            const q = new URLSearchParams()
            ;['search','status','year','policyArea','affectsState','votedInState','voted','groupBy','sort','recent','ceremonial'].forEach(k => {
              if ((params as any)[k]) q.set(k, (params as any)[k])
            })
            if (t.id) q.set('stage', t.id)
            const active = (params.stage || '') === t.id
            return (
              <Link
                key={t.id || 'all'}
                href={`/bills?${q.toString()}`}
                aria-current={active ? 'true' : undefined}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-[--accent] text-white border-[--accent]'
                    : 'bg-[--surface] text-[--text-secondary] border-[--border] hover:border-[--accent] hover:text-[--accent]'
                }`}
              >
                {t.label}
              </Link>
            )
          })}
        </div>
      </BillFilters>

      {/* Quick-filter pill tabs: one row; on phones it scrolls sideways
          rather than wrapping to a second row above the list. */}
      <div className="flex gap-2 mb-4 overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0 sm:flex-wrap scrollbar-hide">
        {([
          { id: 'all',           label: 'All bills' },
          ...(userState ? [{ id: 'affects_state', label: `Affects ${userState}` }] : []),
          { id: 'most_voted',    label: 'Most voted' },
          { id: 'most_lobbied',  label: 'Most lobbied' },
          { id: 'moving',        label: 'Moving this week' },
          { id: 'by_topic',      label: 'By topic' },
        ] as { id: QuickFilter; label: string }[]).map(tab => (
          <Link
            key={tab.id}
            href={quickFilterHref(tab.id)}
            className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              quickFilter === tab.id
                ? 'bg-[--accent] text-white border-[--accent]'
                : 'bg-[--surface] text-[--text-secondary] border-[--border] hover:border-[--accent] hover:text-[--accent]'
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {bills.length === 0 ? (
        <div className="card p-16 text-center">
          <FileText className="w-10 h-10 text-[--text-muted] mx-auto mb-3" />
          <h3 className="font-display text-base font-bold text-[--text] mb-1">No bills found</h3>
          <p className="text-sm text-[--text-muted]">
            {hasAnyFilter ? 'Try adjusting your filters.' : 'Bills will appear once synced.'}
          </p>
        </div>
      ) : groupByPolicy && grouped ? (
        /* ── Grouped view: bills sectioned by policy area ──────────────────── */
        <div className="space-y-8">
          {grouped.map(group => {
            const cfg = AREA_COLORS[group.name] || DEFAULT_AREA_COLOR
            return (
              <section key={group.name}>
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className={`badge ${cfg.bg} ${cfg.color} border ${cfg.border} text-sm`}>
                      {group.name}
                    </span>
                    <span className="text-xs text-[--text-muted]">
                      {group.bills.length} bill{group.bills.length !== 1 ? 's' : ''}
                      {group.votes > 0 && ` · ${group.votes} vote${group.votes !== 1 ? 's' : ''}`}
                      {group.enacted > 0 && ` · ${group.enacted} enacted`}
                    </span>
                  </div>
                  <Link
                    href={`/bills?${(() => { const q = new URLSearchParams(); q.set('policyArea', group.name); ['search','status','year','affectsState','votedInState','voted'].forEach(k => { if ((params as any)[k]) q.set(k, (params as any)[k]) }); return q.toString() })()}`}
                    className="text-xs font-semibold text-[--accent] hover:text-[--accent-hover] transition-colors"
                  >
                    Filter to this area →
                  </Link>
                </div>
                <BillList bills={group.bills} userState={userState} showPolicyBadge={false} />
              </section>
            )
          })}
        </div>
      ) : (
        /* ── Flat list view ─────────────────────────────────────────────────── */
        <BillList bills={bills} userState={userState} />
      )}

      {/* Pagination — flat view only */}
      {!groupByPolicy && totalPages > 1 && (
        <div className="mt-8 flex justify-center gap-2">
          {page > 1 && <Link href={`/bills?${buildQuery(page - 1)}`} className="btn-secondary text-xs px-4 py-2">Previous</Link>}
          <span className="px-4 py-2 text-xs text-[--text-muted]">Page {page} of {totalPages}</span>
          {page < totalPages && <Link href={`/bills?${buildQuery(page + 1)}`} className="btn-secondary text-xs px-4 py-2">Next</Link>}
        </div>
      )}
    </div>
  )
}
