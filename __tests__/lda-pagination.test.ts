import { describe, it, expect, vi, afterEach } from 'vitest'
import { getLobbyingRegistrations, ldaVerifyUrl } from '../lib/api/lda'

// A filing that names H.R. 5304, from firm `f` for client `c`.
const filing = (f: string, c: string, text = 'H.R. 5304, Labor-HHS appropriations') => ({
  registrant: { name: f }, client: { name: c },
  lobbying_activities: [{ description: text }],
})

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as Response

/** Serve `pagesPerYear` pages per year, 2 filings a page. */
function mockLda({ pagesPerYear, failHost }: { pagesPerYear: number; failHost?: string }) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    calls.push(u)
    const url = new URL(u)
    if (failHost && url.origin === failHost) return json({}, 503)
    const year = url.searchParams.get('filing_year')
    const page = Number(url.searchParams.get('page') ?? 1)
    const next = page < pagesPerYear
      ? `${url.origin}/api/v1/filings/?filing_year=${year}&page=${page + 1}` : null
    return json({
      results: [filing(`Firm ${year}-${page}a`, 'Client'), filing(`Firm ${year}-${page}b`, 'Client')],
      next,
    })
  }))
  return calls
}

afterEach(() => vi.unstubAllGlobals())

const lookup = (maxPages = 40) =>
  getLobbyingRegistrations('HR', '5304', 119, [], { maxPages, pageDelayMs: 1 })

describe('LDA pagination', () => {
  it('follows `next` through every page (the API serves 25 a page)', async () => {
    mockLda({ pagesPerYear: 3 })
    const r = await lookup()
    expect(r?.registrations.length).toBe(12) // 2 years × 3 pages × 2 filings
    expect(r?.complete).toBe(true)
  })

  it('says the result is incomplete when the page budget runs out', async () => {
    mockLda({ pagesPerYear: 5 })
    const r = await lookup(4)
    expect(r?.registrations.length).toBe(8)
    expect(r?.complete).toBe(false)
  })

  it('falls back to lda.senate.gov when lda.gov is down', async () => {
    const calls = mockLda({ pagesPerYear: 1, failHost: 'https://lda.gov' })
    expect((await lookup())?.registrations.length).toBe(4)
    expect(calls.some(c => c.startsWith('https://lda.senate.gov'))).toBe(true)
  })

  it('reports unknown (null), not a smaller count, when both hosts fail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)))
    expect(await lookup()).toBeNull()
  })
})

describe('LDA registrations', () => {
  const serve = (byYear: Record<string, unknown[]>) =>
    vi.stubGlobal('fetch', vi.fn(async (u: string) =>
      json({ results: byYear[new URL(u).searchParams.get('filing_year') ?? ''] ?? [], next: null })))
  const quarter = (year: number, period: string, url: string | null, text?: string) => ({
    ...filing('Firm', 'Client', text), filing_year: year, filing_period: period, filing_document_url: url,
  })
  const LINK = 'https://lda.gov/filings/public/filing/'

  it('merges a pair across quarters, keeping the latest filing', async () => {
    serve({
      2026: [quarter(2026, 'first_quarter', `${LINK}b/`), quarter(2026, 'third_quarter', `${LINK}c/`)],
      2025: [quarter(2025, 'fourth_quarter', `${LINK}a/`)],
    })
    expect((await lookup())?.registrations).toEqual([
      expect.objectContaining({ client: 'Client', periods: 3, latestPeriod: 'Q3 2026', filingUrl: `${LINK}c/` }),
    ])
  })

  it('counts a quarter once when its filing was amended', async () => {
    serve({ 2026: [quarter(2026, 'first_quarter', `${LINK}a/`), quarter(2026, 'first_quarter', `${LINK}b/`)] })
    expect((await lookup())?.registrations[0].periods).toBe(1)
  })

  it('ignores filings for a longer bill number', async () => {
    serve({ 2026: [quarter(2026, 'first_quarter', null, 'H.R. 53041, another bill')] })
    expect(await lookup()).toEqual({ registrations: [], complete: true })
  })

  it('never passes on a link to another site', async () => {
    serve({ 2026: [quarter(2026, 'first_quarter', 'javascript:alert(1)')] })
    expect((await lookup())?.registrations[0].filingUrl).toBeNull()
  })

  it('links to the public search page, not the technical API', () => {
    const url = new URL(ldaVerifyUrl('HR', '5304', 119))
    expect(url.pathname).toBe('/filings/public/filing/search/')
    expect(url.searchParams.get('report_issue_area_description')).toBe('H.R. 5304')
    expect(url.searchParams.get('report_year')).toBe('2026')
  })
})
