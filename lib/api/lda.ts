// The same v1 API is served from both hosts. lda.senate.gov went down for
// "maintenance" (Dec 2026) while lda.gov kept answering, and every lookup
// failed, so try lda.gov first and fall back to the Senate host.
const LDA_HOSTS = ['https://lda.gov', 'https://lda.senate.gov']
/** Public site for "verify this yourself" links. */
export const LDA_SITE = 'https://lda.gov'
const LDA_API_KEY = process.env.LDA_API_KEY

// The API returns at most 25 filings per page whatever page_size asks for. We
// used to ask for 100 and never follow `next`, so a bill only ever saw its
// first 25 filings a year: Labor-HHS appropriations (H.R. 5304) showed 44
// firm+client pairs against a true 130, and the NDAA 36 against hundreds.
const LDA_PAGE_SIZE = 25

/**
 * One client + the registrant that filed for it, on one bill. No money: a
 * filing's income/expenses are the filer's total for a quarter across every
 * issue, and nobody reports lobbying spending by bill. The linked filing shows
 * them in context.
 */
export interface LobbyingRegistrationData {
  registrant: string
  client: string
  /** The filer's own words around the mention of this bill. */
  snippet: string
  /** Reporting periods (quarters) in which this pair named the bill. */
  periods: number
  /** The latest of them, e.g. "Q2 2026". */
  latestPeriod: string | null
  /** That latest filing on the public site. */
  filingUrl: string | null
}

// The LDA filings endpoint only offers a free-text filter on issue descriptions
// (filing_specific_lobbying_issues). It SUBSTRING-matches, so "H.R. 1" also
// matches "H.R. 1000" — wildly over-counting. We therefore:
//   1. query with the canonical written form ("H.R. 4405", "S. 1863")
//   2. EXACT-match each returned filing's activity text with a bounded regex
//      so the bill number can't be a prefix of a longer one
// This turns an unreliable substring count into an accurate one.

const SEARCH_PREFIX: Record<string, string> = {
  HR: 'H.R.', S: 'S.', HRES: 'H.Res.', SRES: 'S.Res.',
  HJRES: 'H.J.Res.', SJRES: 'S.J.Res.', HCONRES: 'H.Con.Res.', SCONRES: 'S.Con.Res.',
}
// Token groups as written in filings (e.g. HJRES → "H.J.Res.")
const TYPE_PARTS: Record<string, string[]> = {
  HR: ['H', 'R'], S: ['S'], HRES: ['H', 'RES'], SRES: ['S', 'RES'],
  HJRES: ['H', 'J', 'RES'], SJRES: ['S', 'J', 'RES'],
  HCONRES: ['H', 'CON', 'RES'], SCONRES: ['S', 'CON', 'RES'],
}

function searchTerm(billType: string, billNumber: string): string {
  const t = billType.toUpperCase()
  return `${SEARCH_PREFIX[t] ?? t} ${billNumber}`
}

// Bill numbers RESTART every Congress, so "H.R. 6644" matches filings about a
// completely different bill from a previous Congress. Without this window, the
// 2025 housing bill H.R. 6644 showed 18 "lobbying firms" that were really
// filings about the Global Partnerships Act of 2012 and a 2020 health-insurance
// bill. Constrain every query to the Congress's own two years.
// Congress 119 → 2025-2026; 118 → 2023-2024; etc.
export function congressYears(congress: number | string): [number, number] {
  const n = Number(congress)
  const start = 2 * n + 1787
  return [start, start + 1]
}

/** The public LDA search page, filled in for this bill, so anyone can check us. */
export function ldaVerifyUrl(billType: string, billNumber: string, congress?: number | string): string {
  const params = new URLSearchParams({
    search: 'search',
    report_issue_area_description: searchTerm(billType, billNumber),
  })
  // Bill numbers repeat every Congress; the page takes one year at a time.
  if (congress) params.set('report_year', String(congressYears(congress)[1]))
  return `${LDA_SITE}/filings/public/filing/search/?${params.toString()}`
}

function exactRegex(billType: string, billNumber: string): RegExp {
  const parts = TYPE_PARTS[billType.toUpperCase()] ?? [billType.toUpperCase()]
  const body = parts.join('\\.?\\s*')
  // (?<![A-Za-z]) left boundary; (?!\d) so 4405 doesn't match 44050
  return new RegExp(`(?<![A-Za-z])${body}\\.?\\s*0*${billNumber}(?!\\d)`, 'i')
}

interface LDARawFiling {
  registrant?: { name?: string }
  client?: { name?: string }
  filing_year?: number
  filing_period?: string
  lobbying_activities?: Array<{ description?: string }>
  filing_document_url?: string | null
}

const PERIOD_LABEL: Record<string, string> = {
  first_quarter: 'Q1', second_quarter: 'Q2',
  third_quarter: 'Q3', fourth_quarter: 'Q4',
  mid_year: 'H1', year_end: 'H2',
}

// Unknown period codes fall back to the year alone rather than guessing.
function periodLabel(r: LDARawFiling): string | undefined {
  if (!r.filing_year) return undefined
  const q = r.filing_period ? PERIOD_LABEL[r.filing_period] : undefined
  return q ? `${q} ${r.filing_year}` : String(r.filing_year)
}

const PERIOD_ORDER = ['first_quarter', 'mid_year', 'second_quarter', 'third_quarter', 'year_end', 'fourth_quarter']

/** Sorts periods in time: year first, then place in the year. */
function periodRank(r: LDARawFiling): number {
  return (r.filing_year ?? 0) * 10 + PERIOD_ORDER.indexOf(r.filing_period ?? '') + 1
}

/** Only a link to the LDA site itself: this ends up in an href. */
function publicFilingUrl(url: string | null | undefined): string | null {
  return url && LDA_HOSTS.some(h => url.startsWith(`${h}/filings/`)) ? url : null
}

// Filers name bills like "H.R. 1, Lower Energy Costs Act". Bill numbers
// restart every Congress and filers reuse old wording, so a 2025 filing can
// name the 118th Congress's H.R. 1 while our bill is the 119th's (production
// showed five such filings on the One Big Beautiful Bill Act). If the words
// right after the number name an Act that isn't this bill, it's another bill.
// Commas are excluded from the name on purpose: a list like "H.R. 1, Medicaid,
// SNAP and the Social Security Act" then finds no name and is KEPT — this
// check may only drop filings it can positively identify as another bill.
const NAMED_ACT = /^[\s,:;–—-]*(?:\(|“|"|the\s+)?\s*([A-Z][A-Za-z0-9'’.& -]{1,80}?\bAct\b)/
// Apostrophes go first: filers write "Chinas" for "China’s".
const normTitle = (s: string) => s.toLowerCase().replace(/['’‘]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export function namesOtherBill(textAfterNumber: string, titles: Array<string | null | undefined>): boolean {
  const m = textAfterNumber.match(NAMED_ACT)
  if (!m) return false
  const raw = titles.filter((t): t is string => !!t)
  const known = raw.map(normTitle)
  if (!known.length) return false
  const named = normTitle(m[1])
  if (known.some(t => t.includes(named) || named.includes(t))) return false
  // Congress.gov often titles a bill by its acronym alone ("BINSA Act") while
  // filers write it out ("Biotech Investment National Security Act"). Without
  // this, H.R. 9102 kept 2 of its 12 filers. Same bill if the named Act's
  // initials spell one of the title's acronyms.
  const acronyms = titleAcronyms(raw)
  if (acronyms.size && actInitials(m[1]).some(i => acronyms.has(i))) return false
  return true
}

const SMALL_WORDS = new Set(['of', 'the', 'and', 'for', 'to', 'in', 'on', 'a', 'an', 'by', 'with', 'at', 'from', 'or'])

/** All-caps words of 3+ letters in the bill's titles: "BINSA Act" → BINSA. */
function titleAcronyms(titles: string[]): Set<string> {
  const out = new Set<string>()
  for (const t of titles) for (const w of t.match(/\b[A-Z][A-Z0-9]{2,}\b/g) ?? []) out.add(w)
  return out
}

/** Ways a name can be abbreviated: with/without small words and the final "Act". */
function actInitials(name: string): string[] {
  const words = name.replace(/\bof\s+\d{4}\b/i, '').split(/[^A-Za-z0-9]+/).filter(Boolean)
  const all = words.map(w => w[0].toUpperCase()).join('')
  const big = words.filter(w => !SMALL_WORDS.has(w.toLowerCase())).map(w => w[0].toUpperCase()).join('')
  const noAct = (s: string) => (s.endsWith('A') ? s.slice(0, -1) : s)
  return [...new Set([all, big, noAct(all), noAct(big)])]
}

/** "Fair Access Act of 2026", as opposed to "To amend the Social Security Act…". */
const isActName = (t: string) =>
  /\bAct\b/.test(t) &&
  !/^(?:to|making|providing|expressing|proposing|an act|(?:a )?(?:bill|(?:joint |concurrent )?resolution))\b/i.test(t)

const withoutYear = (s: string) => s.replace(/ of \d{4}$/, '')

/** Some filers put the name first: "Fair Access Act (S. 4470)". */
function endsWithOwnName(textBeforeNumber: string, titles: string[]): boolean {
  const before = ` ${withoutYear(normTitle(textBeforeNumber))}`
  return titles.some(t => isActName(t) && before.endsWith(` ${withoutYear(normTitle(t))}`))
}

interface BillNames {
  titles: string[]
  /**
   * Set only for a bill that has no name of its own: the names of the last
   * Congress's bill with the same number.
   */
  predecessor?: string[]
}

function isOtherBill(before: string, after: string, { titles, predecessor }: BillNames): boolean {
  if (!namesOtherBill(after, titles) || endsWithOwnName(before, titles)) return false
  // Filers coin names for bills that have none, so an unfamiliar name proves
  // nothing. Only the predecessor's name shows the filing means that bill.
  if (predecessor) return predecessor.length > 0 && !namesOtherBill(after, predecessor)
  return true
}

/** Where this bill is first mentioned, and whether any mention was another bill's. */
function findMention(text: string, re: RegExp, names: BillNames): { index: number; dropped: boolean } {
  const all = new RegExp(re.source, 'gi')
  let dropped = false
  for (let m = all.exec(text); m; m = all.exec(text)) {
    if (!isOtherBill(text.slice(0, m.index), text.slice(m.index + m[0].length), names)) return { index: m.index, dropped }
    dropped = true
  }
  return { index: -1, dropped }
}

const XML_ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' }
export const decodeXml = (s: string) => s.replace(/&(?:amp|quot|apos|lt|gt);/g, e => XML_ENTITIES[e]).trim()

/**
 * Every title the official record gives a bill, short titles included. We store
 * only one, and for many bills it is the long "To amend…" form, which filers
 * never use. [] = no such record; null = could not read it.
 */
async function officialTitles(congress: number, billType: string, billNumber: string): Promise<string[] | null> {
  const type = billType.toLowerCase()
  const url = `https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${type}/BILLSTATUS-${congress}${type}${billNumber}.xml`
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    if (res.status === 404) return []
    if (!res.ok) return null
    // Related bills carry a <title> too, so read only the <titles> block.
    const block = (await res.text()).match(/<titles>([\s\S]*?)<\/titles>/)
    if (!block) return null
    return [...block[1].matchAll(/<title>([^<]+)<\/title>/g)].map(m => decodeXml(m[1]))
  } catch {
    return null
  }
}

/** The names to judge a bill's filings by, or null if a record couldn't be read. */
async function billNames(
  stored: string[], billType: string, billNumber: string, congress: number,
): Promise<BillNames | null> {
  const official = await officialTitles(congress, billType, billNumber)
  if (!official) return null
  const titles = [...new Set([...stored, ...official])]
  if (titles.some(isActName)) return { titles }
  const previous = await officialTitles(congress - 1, billType, billNumber)
  return previous && { titles, predecessor: previous.filter(isActName) }
}

type LDAPage = { results?: LDARawFiling[]; next?: string | null }

// GET one page as JSON, or null on any failure. If the server rejects our key
// (lda.gov may not honour keys issued by lda.senate.gov), retry once without
// it: an anonymous answer is slower to get but just as true.
async function getPage(url: string): Promise<LDAPage | null> {
  const attempt = async (withKey: boolean) => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (withKey && LDA_API_KEY) headers['Authorization'] = `Token ${LDA_API_KEY}`
    // Not cached: only the sync reads this, and it wants today's filings. (As a
    // page-render fetch with a 24h life it also forced every bill page to be
    // rebuilt daily, whatever the page's own `revalidate` said.)
    return fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  }
  try {
    let res = await attempt(true)
    if ((res.status === 401 || res.status === 403) && LDA_API_KEY) res = await attempt(false)
    if (!res.ok) return null
    return (await res.json()) as LDAPage
  } catch {
    return null
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface FetchOptions {
  /** Most pages to read for this bill across both years. */
  maxPages: number
  /** Pause between page requests, to stay under the API's rate limit. */
  pageDelayMs?: number
}

export interface LobbyingResult {
  registrations: LobbyingRegistrationData[]
  /** False when maxPages ran out before the last page: a lower bound. */
  complete: boolean
}

/**
 * Every client + registrant pair whose filings name this exact bill.
 * Pass `congress` — without it, filings from earlier Congresses that reused the
 * same bill number are counted too — and the bill's titles, which let us drop
 * filings that name another Act.
 *
 * null = could not determine (request failed or rate-limited). Callers MUST NOT
 * store that as "none": doing so once overwrote verified counts with zeros.
 *
 * `complete: false` means the page budget ran out, so this is a floor ("at
 * least N"). That happens for very low numbers: the API's search ignores
 * punctuation, so "H.R. 1" also returns every H.R. 1xxx filing (~9,000 in
 * 2025–26), far more than one serverless call can page through.
 */
export async function getLobbyingRegistrations(
  billType: string,
  billNumber: string,
  congress?: number | string,
  titles: Array<string | null | undefined> = [],
  opts: FetchOptions = { maxPages: 40 },
): Promise<LobbyingResult | null> {
  if (!billType || !billNumber) return null
  const re = exactRegex(billType, billNumber)

  // Query each year of the bill's Congress separately — the API's filing_year
  // filter is exact-match, so scoping server-side keeps out decades of
  // same-number filings. Newest year first, so a capped read keeps the most
  // recent filings.
  const years: Array<number | undefined> = congress ? [...congressYears(congress)].reverse() : [undefined]
  const delay = opts.pageDelayMs ?? 0

  const firstUrl = (host: string, year?: number) => {
    const url = new URL(`${host}/api/v1/filings/`)
    url.searchParams.set('filing_specific_lobbying_issues', searchTerm(billType, billNumber))
    url.searchParams.set('ordering', '-filing_year')
    url.searchParams.set('page_size', String(LDA_PAGE_SIZE))
    if (year) url.searchParams.set('filing_year', String(year))
    return url.toString()
  }

  // Every page of one year, up to `budget` pages. null = a request failed.
  const readYear = async (year: number | undefined, budget: number) => {
    let first: LDAPage | null = null
    for (const host of LDA_HOSTS) {
      first = await getPage(firstUrl(host, year))
      if (first) break
    }
    if (!first) return null
    const results = [...(first.results ?? [])]
    let next = first.next ?? null
    let pages = 1
    while (next && pages < budget) {
      if (delay) await sleep(delay)
      const page = await getPage(next)
      // A page failing mid-way leaves the total unknown, not smaller.
      if (!page) return null
      results.push(...(page.results ?? []))
      next = page.next ?? null
      pages++
    }
    return { results, pages, complete: !next }
  }

  try {
    // Years in turn, sharing one page budget.
    const yearsRead: Array<Awaited<ReturnType<typeof readYear>>> = []
    let left = opts.maxPages
    for (const y of years) {
      if (left <= 0) { yearsRead.push({ results: [], pages: 0, complete: false }); continue }
      if (yearsRead.length && delay) await sleep(delay)
      const r = await readYear(y, left)
      yearsRead.push(r)
      if (!r) break
      left -= r.pages
    }

    // If ANY year failed we cannot know the true total, so report "unknown"
    // (null) rather than a partial count. A partial is indistinguishable from a
    // real drop once stored, and this number is shown to users as fact.
    if (yearsRead.some(p => p === null)) return null
    const complete = yearsRead.every(p => p!.complete)
    const results = yearsRead.flatMap(p => p!.results)

    // Before dropping anything, get the bill's official names: ours may not be
    // the one filers use (H.R. 9142 lost all four of its filers that way).
    // Most bills never need the extra request.
    let names: BillNames = { titles: titles.filter((t): t is string => !!t) }
    const wouldDrop = results.some(r => (r.lobbying_activities ?? []).some(a => findMention(a.description ?? '', re, names).dropped))
    if (wouldDrop && congress) {
      const full = await billNames(names.titles, billType, billNumber, Number(congress))
      if (!full) return null
      names = full
    }

    const pairs = new Map<string, { data: LobbyingRegistrationData; rank: number; seen: Set<string> }>()

    for (const r of results) {
      const acts = r.lobbying_activities ?? []
      // Exact number match (H.R. 1 ≠ H.R. 1000) that doesn't name another Act.
      const match = acts.find(a => a.description && findMention(a.description, re, names).index !== -1)
      if (!match) continue

      const registrant = r.registrant?.name?.trim() || 'Unknown registrant'
      const client = r.client?.name?.trim() || 'Unknown client'
      const key = `${registrant}|${client}`
      const rank = periodRank(r)
      const pair = pairs.get(key)
      if (pair) {
        // A set, not a tally: an amended filing repeats its quarter.
        pair.seen.add(String(rank))
        pair.data.periods = pair.seen.size
        if (rank <= pair.rank) continue
      }

      // Snippet centered on the actual bill mention — a single LDA filing often
      // lists many bills, so showing the start of the text would surface an
      // unrelated bill. Window around the match instead.
      const full = match.description || ''
      const idx = findMention(full, re, names).index
      const start = Math.max(0, idx - 70)
      const end = Math.min(full.length, idx + 150)
      const latest = {
        snippet: `${start > 0 ? '…' : ''}${full.slice(start, end).trim()}${end < full.length ? '…' : ''}`,
        latestPeriod: periodLabel(r) ?? null,
        filingUrl: publicFilingUrl(r.filing_document_url),
      }
      if (pair) { Object.assign(pair.data, latest); pair.rank = rank }
      else pairs.set(key, { data: { registrant, client, periods: 1, ...latest }, rank, seen: new Set([String(rank)]) })
    }
    return { registrations: [...pairs.values()].map(p => p.data), complete }
  } catch {
    return null
  }
}
