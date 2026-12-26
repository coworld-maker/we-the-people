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

export interface LDAFiling {
  registrant: string
  client: string
  description: string
  // income/expenses are the filer's TOTAL for `period` across every issue and
  // bill in the filing — NOT money attributable to the bill being viewed. Any
  // UI showing these must label them as such (see components/bills/LobbyingPanel).
  income?: number
  expenses?: number
  /** Reporting period the income/expenses total covers, e.g. "Q2 2025". */
  period?: string
}

// The LDA filings endpoint only offers a free-text filter on issue descriptions
// (filing_specific_lobbying_issues). It SUBSTRING-matches, so "H.R. 1" also
// matches "H.R. 1000" — wildly over-counting. We therefore:
//   1. query with the canonical written form ("H.R. 4405", "S. 1863")
//   2. EXACT-match each returned filing's activity text with a bounded regex
//      so the bill number can't be a prefix of a longer one
// This turns an unreliable substring count into an accurate firm count.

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

/** Public LDA URL to verify the underlying filings for a bill. */
export function ldaVerifyUrl(billType: string, billNumber: string, congress?: number | string): string {
  const params = new URLSearchParams({
    filing_specific_lobbying_issues: searchTerm(billType, billNumber),
    ordering: '-filing_year',
  })
  // Link users to the same year-scoped view the panel counts from.
  if (congress) params.set('filing_year', String(congressYears(congress)[1]))
  return `${LDA_SITE}/api/v1/filings/?${params.toString()}`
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
  income?: string | null
  expenses?: string | null
}

const PERIOD_LABEL: Record<string, string> = {
  first_quarter: 'Q1', second_quarter: 'Q2',
  third_quarter: 'Q3', fourth_quarter: 'Q4',
  mid_year: 'H1', year_end: 'H2',
}

// The reporting period is what makes the dollar figure honest: income/expenses
// are a per-period total, so a UI that shows the money must be able to say which
// period. Unknown period codes fall back to the year alone rather than guessing.
function periodLabel(r: LDARawFiling): string | undefined {
  if (!r.filing_year) return undefined
  const q = r.filing_period ? PERIOD_LABEL[r.filing_period] : undefined
  return q ? `${q} ${r.filing_year}` : String(r.filing_year)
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
const normTitle = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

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

/** Index of the first mention of this bill that isn't another bill's, or -1. */
function mentionIndex(text: string, re: RegExp, titles: Array<string | null | undefined>): number {
  const all = new RegExp(re.source, 'gi')
  for (let m = all.exec(text); m; m = all.exec(text)) {
    if (!namesOtherBill(text.slice(m.index + m[0].length), titles)) return m.index
  }
  return -1
}

type LDAPage = { results?: LDARawFiling[]; next?: string | null }

// GET one page as JSON, or null on any failure. If the server rejects our key
// (lda.gov may not honour keys issued by lda.senate.gov), retry once without
// it: an anonymous answer is slower to get but just as true.
async function getPage(url: string): Promise<LDAPage | null> {
  const attempt = async (withKey: boolean) => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (withKey && LDA_API_KEY) headers['Authorization'] = `Token ${LDA_API_KEY}`
    return fetch(url, { headers, next: { revalidate: 86400 }, signal: AbortSignal.timeout(15_000) })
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
  /** Pause between page requests. 0 reads the two years in parallel. */
  pageDelayMs?: number
}

interface ExactResult {
  filings: LDAFiling[]
  /** False when maxPages ran out before the last page: filings is a lower bound. */
  complete: boolean
}

// One fetch shared by both public functions. Exact-matches the bill in the
// activity text and de-dupes by registrant+client.
async function fetchExactFilings(
  billType: string,
  billNumber: string,
  opts: FetchOptions,
  congress?: number | string,
  titles: Array<string | null | undefined> = [],
): Promise<ExactResult | null> {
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
    let yearsRead: Array<Awaited<ReturnType<typeof readYear>>>
    if (delay) {
      // Paced (sync): years in turn, sharing one page budget.
      yearsRead = []
      let left = opts.maxPages
      for (const y of years) {
        if (left <= 0) { yearsRead.push({ results: [], pages: 0, complete: false }); continue }
        if (yearsRead.length) await sleep(delay)
        const r = await readYear(y, left)
        yearsRead.push(r)
        if (!r) break
        left -= r.pages
      }
    } else {
      // Page render: years in parallel, budget split between them.
      const each = Math.max(1, Math.floor(opts.maxPages / years.length))
      yearsRead = await Promise.all(years.map(y => readYear(y, each)))
    }

    // If ANY year failed we cannot know the true total, so report "unknown"
    // (null) rather than a partial count. A partial is indistinguishable from a
    // real drop once stored, and this number is shown to users as fact.
    if (yearsRead.some(p => p === null)) return null
    const complete = yearsRead.every(p => p!.complete)
    const results = yearsRead.flatMap(p => p!.results)
    if (!results.length) return { filings: [], complete }

    const seen = new Set<string>()
    const filings: LDAFiling[] = []

    for (const r of results) {
      const acts = r.lobbying_activities ?? []
      // Exact number match (H.R. 1 ≠ H.R. 1000) that doesn't name another Act.
      const match = acts.find(a => a.description && mentionIndex(a.description, re, titles) !== -1)
      if (!match) continue

      const registrant = r.registrant?.name || 'Unknown Firm'
      const client = r.client?.name || 'Unknown Client'
      const key = `${registrant}|${client}`
      if (seen.has(key)) continue
      seen.add(key)

      // Snippet centered on the actual bill mention — a single LDA filing often
      // lists many bills, so showing the start of the text would surface an
      // unrelated bill. Window around the match instead.
      const full = match.description || ''
      const idx = mentionIndex(full, re, titles)
      const start = Math.max(0, idx - 70)
      const end = Math.min(full.length, idx + 150)
      const description = `${start > 0 ? '…' : ''}${full.slice(start, end).trim()}${end < full.length ? '…' : ''}`

      filings.push({
        registrant,
        client,
        description,
        income: r.income ? parseFloat(r.income) : undefined,
        expenses: r.expenses ? parseFloat(r.expenses) : undefined,
        period: periodLabel(r),
      })
    }
    return { filings, complete }
  } catch {
    return null
  }
}

/**
 * Distinct lobbying firm+client pairs that filed activity on this exact bill.
 * Pass `congress` — without it, filings from earlier Congresses that reused the
 * same bill number are counted too.
 *
 * `partial: true` means the page budget ran out first, so `count` is a floor
 * ("at least N"). That happens for very low numbers: the API's search ignores
 * punctuation, so "H.R. 1" also returns every H.R. 1xxx filing (~9,000 in
 * 2025–26), far more than one serverless call can page through.
 */
export async function getLobbyingFirmCount(
  billType: string, billNumber: string, congress?: number | string,
  titles: Array<string | null | undefined> = [], // this bill's title + popular name
  opts: FetchOptions = { maxPages: 40 },
): Promise<{ count: number; partial: boolean } | null> {
  const res = await fetchExactFilings(billType, billNumber, opts, congress, titles)
  // null = could not determine (fetch failed / rate-limited). Callers MUST NOT
  // persist this as 0 — doing so overwrote verified counts with zeros.
  return res === null ? null : { count: res.filings.length, partial: !res.complete }
}

/** Pages a bill-page render reads: kept small so a cold render stays fast. */
const RENDER_MAX_PAGES = 4

/** How many filings a caller gets back. Display cap, not a data limit. */
export const LOBBYING_ROW_LIMIT = 10

/**
 * Filings for the bill, or null when the lookup failed. Callers must show
 * "couldn't load" for null rather than "no lobbying found" — collapsing the two
 * states tells users a bill has no lobbyists when we simply couldn't check.
 *
 * Returns `total` alongside the capped rows. This used to return the sliced
 * array alone and throw the count away, so the bill page listed 10 filings under
 * a TrustBar badge reading "32 lobbying firms" with nothing explaining the gap —
 * leaving a reader to conclude one of the two numbers was wrong. `total` is the
 * count of distinct firm+client pairs that matched BEFORE the cap (the same
 * number getLobbyingFirmCount returns). Any caller rendering fewer rows than
 * `total` must say so.
 *
 * A render reads only a few pages, so for heavily lobbied bills `complete` is
 * false and `total` is a floor; callers should then prefer the stored count,
 * which the sync computes from every page.
 */
export async function getLobbyingForBill(
  billType: string, billNumber: string, congress?: number | string,
  titles: Array<string | null | undefined> = [], // this bill's title + popular name
): Promise<{ filings: LDAFiling[]; total: number; complete: boolean } | null> {
  const res = await fetchExactFilings(billType, billNumber, { maxPages: RENDER_MAX_PAGES }, congress, titles)
  if (res === null) return null
  return { filings: res.filings.slice(0, LOBBYING_ROW_LIMIT), total: res.filings.length, complete: res.complete }
}
