import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLobbyingRegistrations, namesOtherBill } from '../lib/api/lda'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const xml = (titles: string[]) =>
  // <title> also appears outside <titles>, for related bills; those aren't this bill's names.
  `<billStatus><bill><relatedBills><item><title>Unrelated Decoy Act</title></item></relatedBills>` +
  `<titles>${titles.map(t => `<item><title>${t}</title></item>`).join('')}</titles></bill></billStatus>`

/** `records`: official titles by "congress/type/number", or an HTTP status. */
function serve(filingTexts: string[], records: Record<string, string[] | number> = {}) {
  const lookups: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    const url = new URL(u)
    if (url.host === 'www.govinfo.gov') {
      const [, congress, type, number] = url.pathname.match(/BILLSTATUS-(\d+)([a-z]+)(\d+)\.xml$/)!
      const key = `${congress}/${type}/${number}`
      lookups.push(key)
      const r = records[key] ?? 404
      return typeof r === 'number' ? new Response('', { status: r }) : new Response(xml(r), { status: 200 })
    }
    return json({
      next: null,
      results: url.searchParams.get('filing_year') !== '2026' ? [] : filingTexts.map((description, i) => ({
        registrant: { name: `Firm ${i}` }, client: { name: 'Client' }, filing_year: 2026,
        filing_period: 'first_quarter', lobbying_activities: [{ description }],
      })),
    })
  }))
  return lookups
}

const lookup = (type: string, number: string, titles: string[]) =>
  getLobbyingRegistrations(type, number, 119, titles, { maxPages: 5 })
const count = async (...a: Parameters<typeof lookup>) => (await lookup(...a))?.registrations.length

afterEach(() => vi.unstubAllGlobals())

describe('telling a bill from its namesakes', () => {
  it('ignores how an apostrophe was typed', () => {
    const titles = ['Countering China’s Control of the Caucasus Act']
    expect(namesOtherBill(', Countering Chinas Control of the Caucasus Act, all provisions', titles)).toBe(false)
    expect(namesOtherBill(", Countering China's Control of the Caucasus Act", titles)).toBe(false)
  })

  it("keeps a filing that uses an official name we don't store", async () => {
    serve(['H.R. 9142, Prohibiting Adversarial Patents Act of 2026'], {
      '119/hr/9142': ['Prohibiting Adversarial Patents Act of 2026', 'To amend title 35, United States Code.'],
    })
    expect(await count('HR', '9142', ['To amend title 35, United States Code.'])).toBe(1)
  })

  it('still drops a filing that names a different Act', async () => {
    serve(['H.R. 7463, Extension of Continuing Appropriations and Other Matters Act, 2024'], {
      '119/hr/7463': ['Foster Youth Postsecondary Education Access and Success Act'],
    })
    expect(await count('HR', '7463', ['Foster Youth Postsecondary Education Access and Success Act'])).toBe(0)
  })

  it("does not take a related bill's title for this bill's", async () => {
    serve(['H.R. 7463, Unrelated Decoy Act'], { '119/hr/7463': ['Foster Youth Act'] })
    expect(await count('HR', '7463', ['Foster Youth Act'])).toBe(0)
  })

  it('reads a name written before the number', async () => {
    serve([
      'Strong Farms Act S. 4469 Supporting Urban and Innovative Farming Act S. 4470 USDA reorganization WEATHER Act',
      'Supporting Urban and Innovative Farming Act of 2026 (S. 4470); WEATHER Act',
    ], { '119/s/4470': ['Supporting Urban and Innovative Farming Act of 2026'] })
    expect(await count('S', '4470', ['Supporting Urban and Innovative Farming Act of 2026'])).toBe(2)
  })

  describe('a bill with no official name', () => {
    const NAMELESS = 'A bill to prioritize the finalization of design requirements.'

    it("drops filings naming last Congress's bill of the same number", async () => {
      serve(['S. 4630, Streamlining Federal Cybersecurity Regulations Act'], {
        '119/s/4630': [NAMELESS], '118/s/4630': ['Streamlining Federal Cybersecurity Regulations Act'],
      })
      expect(await count('S', '4630', [NAMELESS])).toBe(0)
    })

    it('keeps a name that is nobody else’s', async () => {
      serve(['H.R. 9064 - Nest Egg Protection Act'], {
        '119/hr/9064': ['To amend the Internal Revenue Code of 1986 to increase an exclusion.'],
        '118/hr/9064': ['Energy Storage for Resilient Homes Act'],
      })
      expect(await count('HR', '9064', ['To amend the Internal Revenue Code of 1986 to increase an exclusion.'])).toBe(1)
    })
  })

  it('reports unknown, not fewer, when the official record cannot be read', async () => {
    serve(['H.R. 9142, Some Act', 'H.R. 9142'], { '119/hr/9142': 503 })
    expect(await lookup('HR', '9142', ['Other Act'])).toBeNull()
    serve(['S. 4630, Some Act'], { '119/s/4630': ['A bill to do things.'], '118/s/4630': 503 })
    expect(await lookup('S', '4630', ['A bill to do things.'])).toBeNull()
  })

  it('goes by the titles we store when there is no official record yet', async () => {
    serve(['H.R. 9142, Some Act', 'H.R. 9142'], { '119/hr/9142': 404 })
    expect(await count('HR', '9142', ['Other Act'])).toBe(1)
  })

  it('looks up the record only when a filing would be dropped', async () => {
    const lookups = serve(['H.R. 9142, Known Act', 'H.R. 9142'], { '119/hr/9142': ['Known Act'] })
    expect(await count('HR', '9142', ['Known Act'])).toBe(2)
    expect(lookups).toEqual([])
  })
})
