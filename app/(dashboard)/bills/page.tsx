import { auth } from '@clerk/nextjs/server'
import { BillService } from '@/lib/services/billService'
import prisma from '@/lib/prisma'
import Link from 'next/link'
import { ChevronRight, FileText, Calendar, Vote as VoteIcon, MapPin, Users } from 'lucide-react'
import BillFilters from '@/components/bills/BillFilters'
import BillTypeBadge from '@/components/bills/BillTypeBadge'
import { getStateImpact, impactBadgeLabel } from '@/lib/data/state-impact-weights'
import { billStatusLabel } from '@/lib/bill-status'
import { lobbyingRegistrationsLabel } from '@/lib/data/lobbyingLabel'
import { billPath } from '@/lib/data/billSlug'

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


// ── Bill card (shared by flat + grouped views) ───────────────────────────────

function BillCard({ bill, userState, showPolicyBadge = true }: {
  bill: any
  userState: string | null
  showPolicyBadge?: boolean
}) {
  const st = billStatusLabel(bill.status)
  const stateImpact = getStateImpact(bill.stateImpacts, userState)

  return (
    <Link href={billPath(bill)} className="group card-interactive flex items-center gap-4 p-5">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          <BillTypeBadge billType={bill.billType} billNumber={bill.billNumber} />
          <span className={`badge border ${st.cls}`}>{st.label}</span>
          {showPolicyBadge && bill.policyArea && (
            <span className="badge bg-[--accent-light] text-[--accent]">{bill.policyArea}</span>
          )}
          {/* Only a state the bill's text names gets a flat claim ("Names GA");
              sector exposure is inferred from public data, so it's hedged. The
              stored reason is the tooltip, so a reader can judge it. */}
          {stateImpact?.notable && userState && (
            <span
              title={stateImpact.reason || undefined}
              className={`badge border flex items-center gap-1 ${stateImpact.tier === 'named'
                ? 'bg-orange-50 text-orange-700 border-orange-200'
                : 'bg-[--surface-secondary] text-[--text-secondary] border-[--border]'}`}
            >
              <MapPin className="w-2.5 h-2.5" /> {impactBadgeLabel(stateImpact.tier, userState)}
            </span>
          )}
        </div>
        <h2 className="text-sm font-semibold text-[--text] group-hover:text-[--accent] transition-colors leading-snug mb-1">
          {bill.shortTitle || bill.title}
        </h2>
        {bill.summary && (
          <p className="text-xs text-[--text-muted] line-clamp-1">{bill.summary.replace(/<[^>]+>/g, '')}</p>
        )}
        <div className="flex items-center gap-4 mt-2 text-xs text-[--text-muted]">
          <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{new Date(bill.introducedDate).toLocaleDateString()}</span>
          {/* Hidden at 0: a column of "0 votes" made the site look empty. */}
          {(bill._count?.votes ?? 0) > 0 && (
            <span className="flex items-center gap-1"><VoteIcon className="w-3 h-3" />{bill._count.votes} {bill._count.votes === 1 ? 'vote' : 'votes'}</span>
          )}
          {bill.lobbyingFirmCount > 0 && (
            <span className="flex items-center gap-1 text-purple-600"><Users className="w-3 h-3" />{lobbyingRegistrationsLabel(bill.lobbyingFirmCount, bill.lobbyingCountPartial)}</span>
          )}
          {bill.aiSummary && <span className="text-[--accent] font-medium">AI analyzed</span>}
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-[--text-muted] group-hover:text-[--accent] transition-colors shrink-0" />
    </Link>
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
    groupBy?: string; sort?: string; recent?: string; ceremonial?: string;
  }>
}) {
  // Public (search engines, links from the landing page and search). Signed in
  // adds the personal filters; signed out, the list is the same without them.
  const { userId } = await auth()

  const params = await searchParams
  const page = parseInt(params.page || '1')
  const limit = 20
  const offset = (page - 1) * limit
  const groupByPolicy = params.groupBy === 'policy'

  const userRow = userId
    ? await prisma.user.findUnique({ where: { clerkId: userId }, select: { id: true, state: true } })
    : null
  const userState = userRow?.state ?? null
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

  // Don't hardcode the Congress number — it was stuck at "118th" while 4,513 of
  // 4,576 bills are from the 119th. Derive it from the most common value so it
  // stays correct across the session boundary.
  const congressRows = await prisma.bill.groupBy({
    by: ['congress'],
    _count: { congress: true },
    orderBy: { _count: { congress: 'desc' } },
    take: 1,
  }).catch(() => [])
  const currentCongress = congressRows[0]?.congress ?? '119'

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
      <div className="mb-6 flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[--text]">Bills</h1>
          <p className="text-sm text-[--text-secondary] mt-1">
            {total} bill{total !== 1 ? 's' : ''} from the {currentCongress}th Congress
            {groupByPolicy && grouped && <> · {grouped.length} polic{grouped.length === 1 ? 'y area' : 'y areas'}</>}
          </p>
          {ceremonialHidden > 0 ? (
            <p className="text-xs text-[--text-muted] mt-1">
              {ceremonialHidden.toLocaleString()} ceremonial resolution{ceremonialHidden !== 1 ? 's' : ''} (awareness
              months, honors, anniversaries) not shown.{' '}
              <Link href={`/bills?${ceremonialToggleQuery(true)}`} className="underline hover:text-[--text]">Show them</Link>
            </p>
          ) : includeCeremonial && !params.search ? (
            <p className="text-xs text-[--text-muted] mt-1">
              Including ceremonial resolutions.{' '}
              <Link href={`/bills?${ceremonialToggleQuery(false)}`} className="underline hover:text-[--text]">Hide them</Link>
            </p>
          ) : null}
        </div>

        {/* View-mode segmented control */}
        <div className="inline-flex rounded-lg border border-[--border] bg-[--surface] overflow-hidden text-xs font-semibold">
          <Link
            href={`/bills?${(() => { const q = new URLSearchParams(); ['search','status','stage','year','policyArea','affectsState','votedInState','voted'].forEach(k => { if ((params as any)[k]) q.set(k, (params as any)[k]) }); return q.toString() })()}`}
            className={`px-3 py-1.5 transition-colors ${!groupByPolicy ? 'bg-[--accent] text-white' : 'text-[--text-secondary] hover:bg-[--surface-secondary]'}`}
          >
            List
          </Link>
          <Link
            href={`/bills?${(() => { const q = new URLSearchParams(); ['search','status','stage','year','policyArea','affectsState','votedInState','voted'].forEach(k => { if ((params as any)[k]) q.set(k, (params as any)[k]) }); q.set('groupBy', 'policy'); return q.toString() })()}`}
            className={`px-3 py-1.5 transition-colors border-l border-[--border] ${groupByPolicy ? 'bg-[--accent] text-white' : 'text-[--text-secondary] hover:bg-[--surface-secondary]'}`}
          >
            By policy area
          </Link>
        </div>
      </div>

      <BillFilters policyAreas={policyAreas} userState={userState} signedIn={!!userId} />

      {/* Legislative stage — the split that matters most to a reader. Most bills
          never leave committee, so "introduced" and "passed the House" sitting
          in one undifferentiated list hides the real signal. */}
      <div className="flex gap-2 flex-wrap mt-4" role="group" aria-label="Filter by legislative stage">
        {([
          { id: '',        label: 'All stages' },
          { id: 'pending', label: 'Not yet passed' },
          { id: 'passed',  label: 'Passed a chamber' },
          { id: 'law',     label: 'Signed into law' },
          { id: 'failed',  label: 'Failed' },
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

      {/* Quick-filter pill tabs */}
      <div className="flex gap-2 flex-wrap mb-4 mt-4">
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
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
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
                <div className="space-y-3">
                  {group.bills.map((bill: any) => (
                    <BillCard key={bill.id} bill={bill} userState={userState} showPolicyBadge={false} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        /* ── Flat list view ─────────────────────────────────────────────────── */
        <div className="space-y-3">
          {bills.map((bill: any) => <BillCard key={bill.id} bill={bill} userState={userState} />)}
        </div>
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
