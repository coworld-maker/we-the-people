/**
 * The bill detail page, shared by two routes:
 *   /bills/[id]            cached for an hour, no viewer — what crawlers and
 *                          signed-out visitors get
 *   /bills/[id]/signed-in  rendered per request with the viewer's vote; the
 *                          middleware rewrites signed-in visitors there
 * Split this way because the page used to call auth() itself, so every one of
 * the ~5,000 bill pages in the sitemap was re-rendered on each crawler visit.
 */

import { TONE } from '@/components/ui/voteTone'
import { cache } from 'react'
import { notFound, permanentRedirect } from 'next/navigation'
import { billPath, billSlug } from '@/lib/data/billSlug'
import Link from 'next/link'
import { ArrowLeft, ExternalLink, Calendar, Zap, RefreshCw, LogIn, ChevronRight } from 'lucide-react'
import { BillService } from '@/lib/services/billService'
import type { VoteService } from '@/lib/services/voteService'
import VotingPanel from '@/components/voting/VotingPanel'
import AISummary from '@/components/bills/AISummary'
import ProsConsPanel from '@/components/bills/ProsConsPanel'
import ImpactPanel from '@/components/bills/ImpactPanel'
import DiscussionBoard from '@/components/bills/DiscussionBoard'
import BillFullText from '@/components/bills/BillFullText'
import LobbyingPanel from '@/components/bills/LobbyingPanel'
import SectionNav from '@/components/ui/SectionNav'
import ShareButton from '@/components/ui/ShareButton'
import FollowButton from '@/components/bills/FollowButton'
import BillStateSentiment from '@/components/bills/BillStateSentiment'
import BillImpactMap from '@/components/bills/BillImpactMap'
import BillTimeline from '@/components/bills/BillTimeline'
import { congressGovBillUrl } from '@/lib/congress-url'
import { displayStatusLabel } from '@/lib/bill-status'
import CitizenImpact from '@/components/bills/CitizenImpact'
import TrustBar from '@/components/bills/TrustBar'
import BillTypeBadge from '@/components/bills/BillTypeBadge'
import RepVotesOnBill from '@/components/bills/RepVotesOnBill'
import RelatedBills from '@/components/bills/RelatedBills'
import BillNews from '@/components/bills/BillNews'
import PageViewTracker from '@/components/ui/PageViewTracker'
import { billSeoTitle, billSeoDescription, billJsonLd, jsonLdScript } from '@/lib/seo/billSeo'
import { proceduralNote, plainAction } from '@/lib/utils/latestAction'

const SECTIONS = [
  { id: 'timeline',   label: 'Timeline' },
  { id: 'summary',    label: 'Summary' },
  { id: 'arguments',  label: 'Arguments' },
  { id: 'sentiment',  label: 'By State' },
  { id: 'discussion', label: 'Discussion' },
]

/**
 * One query per render: generateMetadata and the page share it. `param` is
 * the /bills/[id] URL segment — a readable slug or an old cuid.
 */
const getBill = cache((param: string) => BillService.getBillByParam(param))

/**
 * The bill a /bills/[id] page shows. 404s for no bill; anything that isn't the
 * canonical slug (an old /bills/<cuid> link, odd capitalisation) gets a
 * permanent redirect to /bills/119-hr-5304, so old links and search results
 * keep working and consolidate onto one URL.
 */
export async function resolveBillPage(param: string) {
  const bill = await getBill(param)
  if (!bill) notFound()
  if (param !== billSlug(bill)) permanentRedirect(billPath(bill))
  return bill
}

/** The signed-in reader, or null for the cached public page. */
export interface BillViewer {
  state: string | null
  vote: Awaited<ReturnType<typeof VoteService.getUserVote>>
}

export async function generateBillMetadata(id: string) {
  const bill = await getBill(id)
  // No bill: render the not-found page. Note the HTTP status is still 200 —
  // the route streams (loading.tsx) and Vercel caches the result as an ISR
  // page — but Next adds <meta name="robots" content="noindex"> to it, so
  // search engines drop it. A literal 404 would need a lookup in middleware on
  // every bill view; checked 2026-12-03 and judged not worth the added latency.
  if (!bill) notFound()
  // "S. 5493: Name" — people search by bill number — and a description built
  // from the bill's own facts (see lib/seo/billSeo.ts).
  const name = billSeoTitle(bill)
  const description = billSeoDescription(bill)
  return {
    // The root layout's template appends "| Democracy Unlocked" to the tab
    // title; the Twitter card doesn't use the template, so it carries the name.
    title: name,
    description,
    alternates: { canonical: `https://www.democracyunlocked.com${billPath(bill)}` },
    openGraph: {
      title: name,
      description,
      url: `https://www.democracyunlocked.com${billPath(bill)}`,
      type: 'article',
      // No `images`: ./opengraph-image.tsx in the bill route draws the card
      // (it used to point at /og-default.png, which never existed).
    },
    twitter: { card: 'summary_large_image', title: `${name} | Democracy Unlocked`, description },
  }
}

export default async function BillDetailView({ id, viewer }: { id: string; viewer: BillViewer | null }) {
  const bill = await getBill(id)
  if (!bill) notFound()

  const stats = await BillService.getBillVoteStats(bill.id)
  const userVote = viewer?.vote ?? null
  const totalVotes = stats.totalVotes || 0
  const yesP = totalVotes > 0 ? Math.round((stats.yesCount / totalVotes) * 100) : 0
  const noP  = totalVotes > 0 ? Math.round((stats.noCount  / totalVotes) * 100) : 0
  const absP = totalVotes > 0 ? Math.round((stats.abstainCount / totalVotes) * 100) : 0

  // The shared labels: this page's own copy had no `resolving_differences`,
  // so a bill in conference (H.R. 2347, Dec 2026) was badged "Introduced".
  // "Expired" once the bill's Congress has ended without it becoming law.
  const st = displayStatusLabel(bill.status, bill.congress)
  const congressGovUrl = congressGovBillUrl(bill) ?? 'https://www.congress.gov'

  return (
    <div>
      {/* schema.org Legislation: lets search engines read the bill number,
          sponsor and dates as data rather than guessing from the page text. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(billJsonLd(bill, congressGovBillUrl(bill))) }}
      />
      <PageViewTracker page="bill_detail" />
      <Link href="/bills" className="inline-flex items-center gap-1 text-sm text-[--text-muted] hover:text-[--accent] font-medium mb-6 transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" /> Bills
      </Link>

      {/* Header */}
      <div className="hero-gradient rounded-2xl px-5 py-6 sm:px-8 sm:py-7 mb-6">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <BillTypeBadge billType={bill.billType} billNumber={bill.billNumber} className="bg-white/10 text-white border border-white/10" />
          <span className={`badge border ${st.cls}`}>{st.label}</span>
          {bill.policyArea && (
            <span className="badge bg-white/10 text-white/90 border border-white/20"
              title={(bill as any).policyAreaSource === 'ai' ? 'Suggested by AI; the Library of Congress has not assigned a policy area yet.' : undefined}>
              {bill.policyArea}{(bill as any).policyAreaSource === 'ai' && <span className="ml-1 opacity-75">· AI-suggested</span>}
            </span>
          )}
          <span className="badge bg-white/5 text-white/60 border border-white/10">{bill.congress}th Congress</span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold text-white leading-tight mb-3">
          {bill.shortTitle || bill.title}
        </h1>
        {bill.shortTitle && bill.title !== bill.shortTitle && <p className="text-white/60 text-sm mb-3">{bill.title}</p>}
        <div className="flex items-center gap-5 text-sm text-white/70 flex-wrap">
          <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Introduced {new Date(bill.introducedDate).toLocaleDateString()}</span>
          {(bill as any).latestActionDate && (
            <span className="flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Updated {new Date((bill as any).latestActionDate).toLocaleDateString()}
            </span>
          )}
          <a href={congressGovUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-white transition-colors">
            <ExternalLink className="w-3.5 h-3.5" /> Congress.gov
          </a>
          <ShareButton
            url={`https://www.democracyunlocked.com${billPath(bill)}`}
            title={bill.shortTitle || bill.title}
            text={`"${bill.shortTitle || bill.title}" — AI summary + cast your vote on Democracy Unlocked:`}
            label="Share bill"
            variant="pill"
            className="!bg-white/10 !border-white/20 !text-white hover:!bg-white/20 hover:!border-white/30"
          />
          {viewer && <FollowButton billId={bill.id} className="!bg-white/10 !border-white/20 !text-white hover:!bg-white/20 hover:!border-white/30" />}
        </div>
      </div>

      {bill.latestActionText && (
        <div className="card p-4 mb-4 flex items-start gap-2">
          <Zap className="w-4 h-4 text-[--accent] mt-0.5 shrink-0" />
          {/* Plain words first when a rule covers the phrasing; Congress.gov's
              wording stays underneath so the rewrite can be checked. */}
          <p className="text-sm"><span className="font-semibold text-[--text]">Latest action:</span>{' '}
            {plainAction(bill.latestActionText) ? (
              <>
                <span className="text-[--text]">{plainAction(bill.latestActionText)}</span>
                <span className="block text-xs text-[--text-muted] mt-0.5">Congress.gov: {bill.latestActionText}</span>
              </>
            ) : (
              <span className="text-[--text-secondary]">{bill.latestActionText}</span>
            )}
            {proceduralNote(bill.latestActionText) && (
              <span className="block text-xs text-[--text-muted] mt-0.5">{proceduralNote(bill.latestActionText)}</span>
            )}</p>
        </div>
      )}

      <TrustBar
        lastActionDate={(bill as any).latestActionDate?.toISOString() ?? null}
        lobbyingFirmCount={(bill as any).lobbyingFirmCount ?? null}
        lobbyingCountPartial={!!(bill as any).lobbyingCountPartial}
      />

      <SectionNav sections={SECTIONS} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
        <div className="lg:col-span-2 space-y-6 min-w-0 order-2 lg:order-1 lg:row-span-2">
          <div id="timeline" className="scroll-mt-20">
            <BillTimeline
              status={bill.status}
              expiredCongress={st.expired ? bill.congress : null}
              actions={(bill as any).actions ?? []}
              sponsors={(bill.sponsors as any) ?? []}
              cosponsors={(bill.cosponsors as any) ?? []}
              introducedDate={bill.introducedDate}
              originChamber={bill.originChamber}
              latestActionText={bill.latestActionText}
            />
          </div>
          <div id="summary" className="scroll-mt-20">
            <AISummary billId={bill.id} aiSummary={(bill as any).aiSummary} officialSummary={bill.summary} aiAnalyzedAt={(bill as any).aiAnalyzedAt?.toISOString() || null} />
          </div>
          <div id="arguments" className="scroll-mt-20 space-y-6">
            <ProsConsPanel prosCons={bill.prosCons as any} />
            <ImpactPanel impacts={bill.impacts as any} />
          </div>
          <div id="sentiment" className="scroll-mt-20 grid grid-cols-1 md:grid-cols-2 gap-6">
            <BillStateSentiment billId={bill.id} />
            <BillImpactMap billId={bill.id} userState={viewer?.state ?? null} />
          </div>
          <BillFullText billId={bill.id} initialText={(bill as any).fullText || null} congressGovUrl={congressGovUrl} />

          {Array.isArray(bill.sponsors) && bill.sponsors.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-6 py-4 border-b border-[--border]"><h2 className="font-display text-sm font-bold text-[--text]">Sponsors</h2></div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(bill.sponsors as any[]).map((s: any, i: number) => {
                  const inner = (
                    <>
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0 ${s.party === 'R' ? 'bg-red-500' : s.party === 'D' ? 'bg-blue-500' : 'bg-gray-400'}`}>
                        {s.party || '?'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[--text] truncate">{s.fullName || `${s.firstName} ${s.lastName}`}</p>
                        <p className="text-xs text-[--text-muted]">{s.state}{s.district ? `-${s.district}` : ''}</p>
                      </div>
                      {s.bioguideId && <ChevronRight className="w-4 h-4 text-[--text-muted] shrink-0" />}
                    </>
                  )
                  return s.bioguideId ? (
                    <Link key={i} href={`/scorecards/${s.bioguideId}`}
                      className="flex items-center gap-3 p-3 bg-[--surface-secondary] rounded-lg hover:bg-[--surface-tertiary] hover:ring-1 hover:ring-accent/20 transition-all">
                      {inner}
                    </Link>
                  ) : (
                    <div key={i} className="flex items-center gap-3 p-3 bg-[--surface-secondary] rounded-lg">
                      {inner}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div id="discussion" className="scroll-mt-20">
            <DiscussionBoard billId={bill.id} />
          </div>
        </div>

        {/* Vote — first on mobile (primary action); right column top on desktop */}
        <div className="space-y-6 order-1 lg:order-2 lg:col-start-3 min-w-0">
          {viewer ? (
            <>
              <div id="vote">
                <VotingPanel
                  billId={bill.id}
                  billTitle={bill.shortTitle || bill.title}
                  currentVote={userVote ? { position: userVote.position, reasoning: userVote.reasoning || undefined } : undefined}
                  communityStats={{ yesCount: stats.yesCount, noCount: stats.noCount, abstainCount: stats.abstainCount, totalVotes }}
                />
              </div>
              <RepVotesOnBill
                billId={bill.id}
                userState={viewer.state}
                userVotePosition={userVote?.position ?? null}
              />
            </>
          ) : (
            /* Ungated aha moment — show community stats + sign-up CTA */
            <div id="vote" className="card overflow-hidden">
              <div className="px-5 py-4 border-b border-[--border]">
                <h3 className="font-display text-sm font-bold text-[--text]">Add your voice</h3>
                {/* At 0, "0 citizens have already voted" over three 0% bars made the
                    site look empty; say it plainly and skip the bars. */}
                <p className="text-xs text-[--text-muted] mt-0.5">
                  {totalVotes > 0
                    ? `${totalVotes.toLocaleString()} ${totalVotes === 1 ? 'citizen has' : 'citizens have'} voted`
                    : 'No one has voted on this bill here yet. Yours would be the first.'}
                </p>
              </div>
              <div className="p-5 space-y-3">
                {totalVotes > 0 && [
                  { label: 'Yes', pct: yesP, count: stats.yesCount, tone: TONE.yes },
                  { label: 'No',  pct: noP,  count: stats.noCount,  tone: TONE.no },
                  { label: 'Abstain', pct: absP, count: stats.abstainCount, tone: TONE.other },
                ].map(v => (
                  <div key={v.label}>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-sm font-medium text-[--text]">{v.label}</span>
                      <span className={`text-sm font-semibold ${v.tone.text}`}>{v.pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[--surface-tertiary] overflow-hidden">
                      <div className={`h-2 rounded-full ${v.tone.bar}`} style={{ width: `${v.pct}%` }} />
                    </div>
                  </div>
                ))}
                <Link href={`/sign-up?redirect_url=${billPath(bill)}`}
                  className="btn-primary w-full text-center mt-4 flex items-center justify-center gap-2">
                  <LogIn className="w-4 h-4" /> Sign up to vote &amp; see your rep's position
                </Link>
                <p className="text-2xs text-[--text-muted] text-center">Free · No spam · See how your representatives voted</p>
              </div>
            </div>
          )}
        </div>

        {/* Secondary cards — after the bill content on mobile; right column below vote on desktop */}
        <div className="space-y-6 order-3 lg:col-start-3 min-w-0">
          <CitizenImpact totalVotes={totalVotes} />
          <LobbyingPanel bill={bill} />

          {bill.subjects && bill.subjects.length > 0 && (
            <div className="card p-5">
              <h3 className="font-display text-sm font-bold text-[--text] mb-3">Topics</h3>
              <div className="flex flex-wrap gap-1.5">
                {bill.subjects.map((s: string, i: number) => (
                  <span key={i} className="badge bg-[--surface-secondary] text-[--text-secondary] border border-[--border]">{s}</span>
                ))}
              </div>
            </div>
          )}

          {/* External coverage — labeled by source lean, never curated */}
          <BillNews billId={bill.id} />

          {/* Cross-links — keep share-link visitors from dead-ending here */}
          <RelatedBills billId={bill.id} policyArea={bill.policyArea ?? null} />
        </div>
      </div>
    </div>
  )
}
