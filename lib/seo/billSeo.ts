/**
 * What search engines see for a bill page: title, meta description, the
 * schema.org Legislation block, and the sitemap's lastmod/priority.
 *
 * Pure functions — no DB access — so they're unit-tested directly.
 *
 * Why this exists: 99% of bills have no Congress.gov summary, so every one of
 * those pages had the same boilerplate description ("AI summary, community
 * vote, and rep breakdown for S 5493.") — near-duplicate snippets that also
 * promised a summary the page didn't have. The description is now built from
 * facts we hold for every bill.
 */
import { formatBillCode } from '@/lib/data/repVotes'
import { lobbyingRegistrationsLabel } from '@/lib/data/lobbyingLabel'
import { billPath } from '@/lib/data/billSlug'
import { plainAction } from '@/lib/utils/latestAction'

export interface BillSeoInput {
  billType: string
  billNumber: string
  congress: string
  title: string
  shortTitle?: string | null
  summary?: string | null
  sponsors?: unknown
  status?: string | null
  originChamber?: string | null
  policyArea?: string | null
  latestActionDate?: Date | string | null
  latestActionText?: string | null
  introducedDate?: Date | string | null
  lobbyingFirmCount?: number | null
  lobbyingCountPartial?: boolean | null
}

const SITE = 'https://www.democracyunlocked.com'

// Stages from lib/bill-status.ts, in plain words.
const STATUS_TEXT: Record<string, string> = {
  enacted: 'Became law',
  resolving_differences: 'Chambers resolving differences',
  passed_both: 'Passed both chambers',
  passed_chamber: 'Passed one chamber',
  reported: 'Reported by committee',
  failed: 'Failed or set aside',
  in_committee: 'In committee',
  introduced: 'Introduced',
}

const BILL_TYPE_NAME: Record<string, string> = {
  HR: 'House Bill', S: 'Senate Bill',
  HRES: 'House Resolution', SRES: 'Senate Resolution',
  HJRES: 'House Joint Resolution', SJRES: 'Senate Joint Resolution',
  HCONRES: 'House Concurrent Resolution', SCONRES: 'Senate Concurrent Resolution',
}

/** Resolutions that only express an opinion or set procedure; rarely searched. */
export const CEREMONIAL_TYPES = new Set(['HRES', 'SRES', 'HCONRES', 'SCONRES'])

const DESCRIPTION_MAX = 200

const normType = (t: string) => t.replace(/[.\s]/g, '').toUpperCase()

function toDate(d: Date | string | null | undefined): Date | null {
  if (!d) return null
  const date = d instanceof Date ? d : new Date(d)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

/**
 * The introduced date, only when it is a real date. ~1,100 bills carry the
 * timestamp of the sync that created them instead (it has a time of day, and
 * is often later than the bill's latest action), which must not be published
 * as the introduction date.
 */
export function reliableIntroducedDate(bill: Pick<BillSeoInput, 'introducedDate' | 'latestActionDate'>): Date | null {
  const intro = toDate(bill.introducedDate)
  if (!intro) return null
  const midnight = intro.getUTCHours() === 0 && intro.getUTCMinutes() === 0 && intro.getUTCSeconds() === 0
  if (!midnight) return null
  const action = toDate(bill.latestActionDate)
  if (action && intro > action) return null
  return intro
}

interface Sponsor { firstName?: string; lastName?: string; fullName?: string; party?: string; state?: string }

export function firstSponsor(sponsors: unknown): Sponsor | null {
  if (!Array.isArray(sponsors) || sponsors.length === 0) return null
  const s = sponsors[0] as Sponsor
  return s && (s.fullName || s.lastName) ? s : null
}

/**
 * Some rows store Congress.gov's full name, "Rep. Smith, Pat [D-CO-5]", which
 * already carries the title and party we add ("Rep. Rep. Smith…").
 */
const TITLED = /^(Rep|Sen|Del)\.\s+/

function sponsorName(s: Sponsor): string {
  if (s.firstName && s.lastName) return `${s.firstName} ${s.lastName}`
  const full = s.fullName?.replace(TITLED, '').replace(/\s*\[[^\]]*\]\s*$/, '')
  return full || s.lastName || ''
}

export function sponsorText(s: Sponsor, chamber: string | null | undefined): string {
  const c = chamber?.toLowerCase()
  const own = s.fullName?.match(TITLED)?.[1]
  const honorific = own ? `${own}. ` : c === 'senate' ? 'Sen. ' : c === 'house' ? 'Rep. ' : ''
  const tag = s.party && s.state ? ` (${s.party}-${s.state})` : ''
  return `${honorific}${sponsorName(s)}${tag}`
}

/** Trim to `max` characters at a word boundary, with an ellipsis if cut. */
function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

export function billName(bill: Pick<BillSeoInput, 'shortTitle' | 'title'>): string {
  return (bill.shortTitle || bill.title).trim()
}

/** "S. 5493: Ban Artificial Superintelligence Act of 2026" — people search by number. */
export function billSeoTitle(bill: BillSeoInput): string {
  const code = formatBillCode(bill.billType, bill.billNumber)
  const name = billName(bill)
  const plain = (s: string) => s.replace(/[.\s]/g, '').toUpperCase()
  return plain(name).startsWith(plain(code)) ? name : `${code}: ${name}`
}

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' }

/**
 * Congress.gov summary HTML → plain text. Its summaries open with the bill's
 * title as a bold heading (<p><strong>Title</strong></p>), which in a search
 * snippet just repeats the page title, so that heading is dropped.
 */
export function summaryText(html: string | null | undefined): string {
  if (!html) return ''
  return html
    .replace(/^\s*<p>\s*<strong>[\s\S]*?<\/strong>\s*<\/p>/i, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(nbsp|amp|quot|#39|lt|gt);/g, m => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim()
}

export function billSeoDescription(bill: BillSeoInput): string {
  const code = formatBillCode(bill.billType, bill.billNumber)
  const summary = summaryText(bill.summary)
  if (summary) return clip(`${code}: ${summary}`, DESCRIPTION_MAX)

  const parts: string[] = []
  const sponsor = firstSponsor(bill.sponsors)
  parts.push(sponsor
    ? `${code}, sponsored by ${sponsorText(sponsor, bill.originChamber)}.`
    : `${code}, ${bill.congress}th Congress.`)

  const status = bill.status ? STATUS_TEXT[bill.status] : null
  const action = toDate(bill.latestActionDate)
  if (status && action) parts.push(`${status}; latest action ${formatDate(action)}.`)
  else if (status) parts.push(`${status}.`)
  else if (action) parts.push(`Latest action ${formatDate(action)}.`)

  const n = bill.lobbyingFirmCount ?? 0
  if (n > 0) parts.push(`Named in ${lobbyingRegistrationsLabel(n, bill.lobbyingCountPartial)}.`)
  // Optional extras go in whole or not at all, so a long description drops
  // the tagline rather than ending mid-sentence.
  for (const extra of [bill.policyArea ? `${bill.policyArea}.` : null, 'Status, sponsors, votes and lobbying.']) {
    if (extra && [...parts, extra].join(' ').length <= DESCRIPTION_MAX) parts.push(extra)
  }

  return clip(parts.join(' '), DESCRIPTION_MAX)
}

/**
 * The text on a bill's share image (app/(dashboard)/bills/[id]/opengraph-image).
 * Same facts and rules as the description: nothing the record doesn't hold —
 * no AI summary, no vote tallies, no dollar figures — and optional lines are
 * null rather than a placeholder, so the image simply leaves them out.
 */
export interface BillShareCard {
  code: string
  kind: string
  congress: string
  title: string
  status: string
  latestAction: string | null
  /** Where the bill stands, in plain words — rule-based from Congress.gov's text, no AI (lib/utils/latestAction). */
  whereItStands: string | null
  sponsor: string | null
  lobbying: string | null
}

export const SHARE_TITLE_MAX = 150

export function billShareCard(bill: BillSeoInput): BillShareCard {
  const type = normType(bill.billType)
  const sponsor = firstSponsor(bill.sponsors)
  const action = toDate(bill.latestActionDate)
  const n = bill.lobbyingFirmCount ?? 0
  return {
    code: formatBillCode(bill.billType, bill.billNumber),
    kind: BILL_TYPE_NAME[type] ?? 'Legislation',
    congress: `${bill.congress}th Congress`,
    title: clip(billName(bill), SHARE_TITLE_MAX),
    status: STATUS_TEXT[bill.status ?? ''] ?? STATUS_TEXT.introduced,
    latestAction: action ? `Latest action ${formatDate(action)}` : null,
    whereItStands: plainAction(bill.latestActionText),
    sponsor: sponsor ? `Sponsored by ${sponsorText(sponsor, bill.originChamber)}` : null,
    lobbying: n > 0 ? `Named in ${lobbyingRegistrationsLabel(n, bill.lobbyingCountPartial)}` : null,
  }
}

/**
 * schema.org Legislation for the bill page. Render it with jsonLdScript(),
 * which escapes it for a <script> tag.
 */
export function billJsonLd(bill: BillSeoInput & { id: string }, congressGovUrl?: string | null) {
  const sponsor = firstSponsor(bill.sponsors)
  const intro = reliableIntroducedDate(bill)
  const action = toDate(bill.latestActionDate)
  const typeName = BILL_TYPE_NAME[normType(bill.billType)]
  const short = bill.shortTitle?.trim()
  return {
    '@context': 'https://schema.org',
    '@type': 'Legislation',
    name: billName(bill),
    ...(short && short !== bill.title.trim() ? { alternateName: bill.title.trim() } : {}),
    legislationIdentifier: formatBillCode(bill.billType, bill.billNumber),
    ...(typeName ? { legislationType: typeName } : {}),
    legislationJurisdiction: 'US',
    url: `${SITE}${billPath(bill)}`,
    ...(congressGovUrl ? { sameAs: congressGovUrl } : {}),
    ...(intro ? { legislationDate: intro.toISOString().slice(0, 10) } : {}),
    ...(action ? { dateModified: action.toISOString().slice(0, 10) } : {}),
    ...(bill.policyArea ? { about: bill.policyArea } : {}),
    ...(sponsor ? { sponsor: { '@type': 'Person', name: sponsorName(sponsor) } } : {}),
  }
}

/** JSON for an inline <script type="application/ld+json">, safe against `</script>`. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/**
 * Sitemap lastmod: when the bill last changed in Congress. Our own syncs touch
 * updatedAt on ~90% of bills every night, and a lastmod that always says
 * "today" is one Google learns to ignore.
 */
export function billLastModified(bill: Pick<BillSeoInput, 'latestActionDate' | 'introducedDate'>): Date | undefined {
  return toDate(bill.latestActionDate) ?? reliableIntroducedDate(bill) ?? undefined
}

/** Ceremonial resolutions rank below bills that can become law. */
export function billSitemapPriority(billType: string): number {
  return CEREMONIAL_TYPES.has(normType(billType)) ? 0.3 : 0.6
}
