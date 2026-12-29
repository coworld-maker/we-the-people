import Link from 'next/link'
import { ChevronDown, ExternalLink } from 'lucide-react'
import prisma from '@/lib/prisma'
import AllRegistrations from '@/components/bills/AllRegistrations'
import { ldaVerifyUrl } from '@/lib/api/lda'
import { lobbyingRows, leadClients, PAGE_ROWS } from '@/lib/data/lobbying'
import { firstSponsor, sponsorText } from '@/lib/seo/billSeo'

interface Props {
  bill: {
    id: string
    congress: string
    billType: string
    billNumber: string
    status?: string | null
    originChamber?: string | null
    sponsors: unknown
    lobbyingFirmCount: number | null
    lobbyingCountPartial: boolean
  }
}

interface Employer { employer: string; total: number; count: number }

/** The stored JSON, ignoring anything that isn't the expected shape. */
function employersFrom(json: unknown): Employer[] {
  if (!Array.isArray(json)) return []
  return json.filter((e): e is Employer =>
    typeof e?.employer === 'string' && typeof e?.total === 'number' && typeof e?.count === 'number')
}

function money(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`
  return `$${Math.round(n)}`
}

async function sponsorDonors(bioguideId: string | undefined) {
  if (!bioguideId) return null
  return prisma.representative.findUnique({
    where: { bioguideId },
    select: { fullName: true, topEmployers: true, topEmployersCycle: true, topEmployersAt: true },
  }).catch(e => { console.error('[WhosBehind] sponsor', e); return null })
}

const SUMMARY_CLS =
  'flex items-center gap-1.5 min-h-[44px] py-2.5 text-sm font-semibold text-[--accent] cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:underline'

/**
 * "Who's behind this bill?": who reported lobbying on it, who sponsored it, and
 * where the sponsor's campaign donors work. Read only from our own database;
 * the syncs do the outside lookups.
 *
 * Wording rules, each of which was once a real mistake here:
 *  - "lobbied on", never "for" or "against": filings don't say which.
 *  - No dollar figure next to a lobbying client: filers report one total per
 *    quarter across every issue, never an amount per bill.
 *  - Donor money is from PEOPLE who work at an employer. Companies can't give to
 *    federal candidates, and none of it is tied to this bill.
 *  - "Not checked" and "couldn't load" are never shown as "none".
 */
export default async function WhosBehind({ bill }: Props) {
  const sponsor = firstSponsor(bill.sponsors)
  const bioguideId = (sponsor as { bioguideId?: string } | null)?.bioguideId
  const count = bill.lobbyingFirmCount
  const lobbied = count !== null && count > 0
  const [rows, donorInfo] = await Promise.all([
    lobbied ? lobbyingRows(bill.id, PAGE_ROWS) : Promise.resolve([]),
    sponsorDonors(bioguideId),
  ])

  const noun = bill.status === 'enacted' ? 'law' : 'bill'
  const names = leadClients(rows ?? [])
  const plural = count !== 1 || bill.lobbyingCountPartial
  const employers = donorInfo?.topEmployersAt ? employersFrom(donorInfo.topEmployers).slice(0, 5) : []

  return (
    <section id="behind" aria-labelledby="behind-title" className="card p-5 sm:p-6 mb-4 scroll-mt-20">
      <h2 id="behind-title" className="font-serif text-xl sm:text-2xl text-[--text]">
        Who&apos;s behind this {noun}?
      </h2>

      <p className="mt-2 text-[15px] leading-relaxed text-[--text-secondary] break-words">
        {lobbied ? (
          <>
            <strong className="font-semibold text-[--text]">
              {bill.lobbyingCountPartial && 'At least '}{count.toLocaleString()} lobbying registration{plural ? 's' : ''}
            </strong>{' '}
            {plural ? 'name' : 'names'} this {noun}
            {names.length > 0 && (
              <>, {names.length < count ? 'including' : 'from'}{' '}
                <span className="text-[13px] font-medium text-[--text]">{names.join(' · ')}</span>
              </>
            )}
            {names.at(-1)?.endsWith('.') ? '' : '.'}
          </>
        ) : count === 0 ? (
          <>We found no lobbying filings that name this {noun}.</>
        ) : (
          <>We haven&apos;t checked lobbying filings for this {noun} yet.</>
        )}
        {sponsor && (
          <>
            {' '}Sponsored by{' '}
            {bioguideId
              ? <Link href={`/scorecards/${bioguideId}`} className="font-semibold text-[--accent] hover:underline">{sponsorText(sponsor, bill.originChamber)}</Link>
              : <span className="font-semibold text-[--text]">{sponsorText(sponsor, bill.originChamber)}</span>}.
          </>
        )}
      </p>

      <div className="mt-2 divide-y divide-[--border]">
        {lobbied && (
          <details className="group">
            <summary className={SUMMARY_CLS}>
              See who lobbied
              <ChevronDown className="w-4 h-4 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="pb-4">
              <p className="text-xs text-[--text-muted] leading-relaxed">
                From filings under the Lobbying Disclosure Act. They show who lobbied on this {noun}, not
                whether they were for or against it, or how much they spent on it. Names are as filed.
                Those who reported on it in the most quarters come first, then alphabetical.
              </p>
              {rows && rows.length > 0 ? (
                <AllRegistrations billId={bill.id} initial={rows} total={count} />
              ) : (
                <p className="mt-2 text-sm text-[--text-secondary]">
                  We don&apos;t have the names on this page yet. The official search below lists them.
                </p>
              )}
              <a href={ldaVerifyUrl(bill.billType, bill.billNumber, bill.congress)}
                target="_blank" rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 min-h-[44px] text-xs font-semibold text-[--accent] hover:underline">
                Check this on lda.gov<span className="sr-only"> (opens in a new tab)</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </details>
        )}

        {employers.length > 0 && donorInfo && (
          <details className="group">
            <summary className={SUMMARY_CLS}>
              See who funds the sponsor&apos;s campaign
              <ChevronDown className="w-4 h-4 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="pb-4">
              <p className="text-sm font-semibold text-[--text]">
                Where {donorInfo.fullName}&apos;s individual donors work
                {donorInfo.topEmployersCycle && ` · ${donorInfo.topEmployersCycle} cycle`}
              </p>
              {/* Before the figures, not after: "LOCKHEED MARTIN $47,000" on its
                  own reads as the company giving money, which is illegal. */}
              <p className="mt-1 text-xs text-[--text-muted] leading-relaxed">
                Money from people who work there, not from the organization: companies and unions can&apos;t
                give to federal candidates. It covers the whole campaign and isn&apos;t tied to this {noun}.
              </p>
              <ul className="mt-2 divide-y divide-[--border]">
                {employers.map(e => (
                  <li key={e.employer} className="py-2 flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-sm text-[--text-secondary] break-words">{e.employer}</span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-[--text-muted] tabular-nums">
                      {e.count.toLocaleString()} {e.count === 1 ? 'donation' : 'donations'}
                      <span className="ml-2 text-sm font-medium text-[--text-secondary]">{money(e.total)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-[--text-muted]">
                Itemized contributions reported to the FEC, by the employer each donor gave.
              </p>
            </div>
          </details>
        )}
      </div>
    </section>
  )
}
