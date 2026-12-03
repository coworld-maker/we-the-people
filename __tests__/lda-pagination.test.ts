import { describe, it, expect, vi, afterEach } from 'vitest'
import { getLobbyingFirmCount, getLobbyingForBill } from '../lib/api/lda'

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

describe('LDA pagination', () => {
  it('follows `next` through every page (the API serves 25 a page)', async () => {
    mockLda({ pagesPerYear: 3 })
    const r = await getLobbyingFirmCount('HR', '5304', 119, [], { maxPages: 40, pageDelayMs: 1 })
    expect(r).toEqual({ count: 12, partial: false }) // 2 years × 3 pages × 2 filings
  })

  it('marks the count partial when the page budget runs out', async () => {
    mockLda({ pagesPerYear: 5 })
    const r = await getLobbyingFirmCount('HR', '5304', 119, [], { maxPages: 4, pageDelayMs: 1 })
    expect(r).toEqual({ count: 8, partial: true })
  })

  it('falls back to lda.senate.gov when lda.gov is down', async () => {
    const calls = mockLda({ pagesPerYear: 1, failHost: 'https://lda.gov' })
    const r = await getLobbyingFirmCount('HR', '5304', 119, [], { maxPages: 40, pageDelayMs: 1 })
    expect(r).toEqual({ count: 4, partial: false })
    expect(calls.some(c => c.startsWith('https://lda.senate.gov'))).toBe(true)
  })

  it('reports unknown (null), not a smaller count, when both hosts fail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)))
    expect(await getLobbyingFirmCount('HR', '5304', 119, [], { maxPages: 40, pageDelayMs: 1 })).toBeNull()
  })

  it('a page render reads a few pages and says the total is incomplete', async () => {
    mockLda({ pagesPerYear: 10 })
    const r = await getLobbyingForBill('HR', '5304', 119)
    expect(r?.complete).toBe(false)
    expect(r?.filings.length).toBe(8) // 4 pages × 2, under the 10-row cap
  })
})
