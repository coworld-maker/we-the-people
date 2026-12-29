// "Who's behind this bill?" against a real (local, throwaway) Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextRequest } from 'next/server'
import { startTestDb } from './helpers/test-db'
import type { LobbyingRegistrationData } from '@/lib/api/lda'

const lookup = vi.fn()
vi.mock('@/lib/api/lda', async orig => ({
  ...(await orig<typeof import('@/lib/api/lda')>()),
  getLobbyingRegistrations: (...a: unknown[]) => lookup(...a),
}))
const refreshed: string[] = []
vi.mock('@/lib/data/refreshBillPages', () => ({
  refreshBillPage: (b: { billNumber: string }) => { refreshed.push(b.billNumber) },
}))

let t: Awaited<ReturnType<typeof startTestDb>>
let prisma: typeof import('@/lib/prisma')['default']
let store: typeof import('@/lib/data/lobbying')

beforeAll(async () => {
  t = await startTestDb()
  prisma = (await import('@/lib/prisma')).default
  store = await import('@/lib/data/lobbying')
}, 60_000)
afterAll(() => t.stop())
beforeEach(async () => {
  lookup.mockReset()
  refreshed.length = 0
  await prisma.bill.deleteMany()
  await prisma.representative.deleteMany()
})

const NOW = new Date('2026-12-29T12:00:00Z')
let n = 0
const bill = (data: Record<string, unknown> = {}) => prisma.bill.create({
  data: {
    congress: '119', billType: 'HR', billNumber: String(++n), title: `Test Act ${n}`,
    introducedDate: new Date('2026-01-05'), latestActionDate: new Date('2026-12-10'),
    status: 'introduced', originChamber: 'House', sponsors: [], cosponsors: [], ...data,
  } as never,
})
const reg = (client: string, over: Partial<LobbyingRegistrationData> = {}): LobbyingRegistrationData => ({
  registrant: 'Firm LLC', client, snippet: 'H.R. 1', periods: 1, latestPeriod: 'Q3 2026', filingUrl: null, ...over,
})
const many = (count: number) => Array.from({ length: count }, (_, i) => reg(`Client ${String(i).padStart(3, '0')}`))
const names = async (id: string) => (await store.lobbyingRows(id))!.map(r => r.client)

describe('saveLobbying', () => {
  it('stores names and count, and reports no change the second time', async () => {
    const b = await bill()
    const result = { registrations: [reg('A'), reg('B')], complete: true }
    expect(await store.saveLobbying(b, result)).toEqual({ status: 'saved', changed: true, count: 2 })
    const again = await prisma.bill.findUniqueOrThrow({ where: { id: b.id } })
    expect(again).toMatchObject({ lobbyingFirmCount: 2, lobbyingCountPartial: false })
    expect(again.lobbyingCheckedAt).toBeInstanceOf(Date)
    expect(await store.saveLobbying(again, result)).toMatchObject({ changed: false })
  })

  it('a complete lookup replaces the list', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: [reg('A'), reg('B')], complete: true })
    await store.saveLobbying({ ...b, lobbyingFirmCount: 2 }, { registrations: [reg('B', { periods: 2 }), reg('C')], complete: true })
    expect(await names(b.id)).toEqual(['B', 'C'])
  })

  it('a partial lookup only adds: no name, quarter or count is lost', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: [reg('A'), reg('B', { periods: 5 })], complete: true })
    const saved = await store.saveLobbying({ ...b, lobbyingFirmCount: 9 },
      { registrations: [reg('B', { periods: 1 }), reg('C')], complete: false })
    expect(saved.count).toBe(9)
    expect(await names(b.id)).toEqual(['B', 'A', 'C'])
    expect((await store.lobbyingRows(b.id))![0].periods).toBe(5)
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: b.id } })).lobbyingCountPartial).toBe(true)
  })

  it('treats an empty answer for a much-lobbied bill as a failure', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: many(5), complete: true })
    const saved = await store.saveLobbying({ ...b, lobbyingFirmCount: 5 }, { registrations: [], complete: true })
    expect(saved).toEqual({ status: 'suspect', changed: false, count: 5 })
    expect(await names(b.id)).toHaveLength(5)
  })
})

describe('dueForCheck', () => {
  it('knows the last filing deadline', () => {
    expect(store.lastFilingDeadline(NOW).toISOString()).toBe('2026-10-21T00:00:00.000Z')
    expect(store.lastFilingDeadline(new Date('2027-01-10')).toISOString()).toBe('2026-10-21T00:00:00.000Z')
    expect(store.lastFilingDeadline(new Date('2027-01-22')).toISOString()).toBe('2027-01-21T00:00:00.000Z')
  })

  it('picks never-checked and out-of-date bills, not settled ones', async () => {
    const before = new Date('2026-09-01'), after = new Date('2026-11-01')
    const due = [
      await bill(),
      await bill({ lobbyingFirmCount: 3 }), // counted before names were stored
      await bill({ lobbyingFirmCount: 3, lobbyingCheckedAt: before }),
    ]
    await bill({ lobbyingFirmCount: 3, lobbyingCheckedAt: after })
    await bill({ lobbyingFirmCount: 0, lobbyingCheckedAt: before, latestActionDate: new Date('2026-01-10') })
    // The 118th's last filings were due January 2025; checked since, so done.
    await bill({ congress: '118', lobbyingFirmCount: 3, lobbyingCheckedAt: new Date('2025-06-01') })
    const found = await prisma.bill.findMany({ where: store.dueForCheck(NOW), select: { id: true } })
    expect(found.map(b => b.id).sort()).toEqual(due.map(b => b.id).sort())
  })
})

describe('POST /api/sync-lobbying', () => {
  const run = async (body: object) => {
    vi.stubEnv('CRON_SECRET', 'local-test-value')
    const { POST } = await import('@/app/api/sync-lobbying/route')
    const res = await POST(new NextRequest('http://localhost/api/sync-lobbying', {
      method: 'POST', headers: { authorization: 'Bearer local-test-value' }, body: JSON.stringify(body),
    }))
    vi.unstubAllEnvs()
    return res.json()
  }

  it('does not step over a bill for each one it saves', async () => {
    await bill(); await bill()
    lookup.mockResolvedValue({ registrations: [reg('A')], complete: true })
    expect(await run({ limit: 1, offset: 0 })).toMatchObject({ updated: 1, changed: 1, nextOffset: 0 })
    expect(await run({ limit: 1, offset: 0 })).toMatchObject({ updated: 1, nextOffset: null })
    expect(await prisma.bill.count({ where: { lobbyingFirmCount: 1 } })).toBe(2)
  })

  it('steps past a failed lookup, keeps what was stored, and rebuilds no page', async () => {
    const b = await bill({ lobbyingFirmCount: 3 })
    await bill({ lobbyingFirmCount: 2 })
    lookup.mockResolvedValue(null)
    expect(await run({ limit: 1, offset: 0 })).toMatchObject({ updated: 0, skipped: 1, nextOffset: 1 })
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: b.id } })).lobbyingFirmCount).toBe(3)
    expect(refreshed).toEqual([])
  })
})

describe('GET /api/bills/[id]/lobbying', () => {
  it('returns every stored registration in page order', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: [...many(30), reg('Zed', { periods: 4 })], complete: true })
    const { GET } = await import('@/app/api/bills/[id]/lobbying/route')
    const res = await GET(new Request('http://localhost'), { params: Promise.resolve({ id: b.id }) })
    const { registrations } = await res.json()
    expect(registrations).toHaveLength(31)
    expect(registrations[0].client).toBe('Zed')
  })
})

describe('featuredLobbying', () => {
  const lobbied = async (count: number, data: Record<string, unknown> = {}) => {
    const b = await bill(data)
    await store.saveLobbying(b, { registrations: many(count), complete: true })
    return b
  }

  it('leads with a moving bill of the sitting Congress', async () => {
    const open = await lobbied(12)
    await lobbied(20, { status: 'enacted' })
    await lobbied(30, { latestActionDate: new Date('2026-02-01') }) // stalled
    await lobbied(9) // too few to say much
    await bill({ lobbyingFirmCount: 99 }) // counted, but no names yet
    const f = await store.featuredLobbying(NOW)
    expect(f).toMatchObject({ isLaw: false, count: 12, clients: ['Client 000', 'Client 001', 'Client 002'] })
    expect(f!.bill.id).toBe(open.id)
  })

  it('switches to laws once the Congress has ended', async () => {
    await lobbied(12)
    const law = await lobbied(20, { status: 'enacted' })
    const f = await store.featuredLobbying(new Date('2027-01-05T12:00:00Z'))
    expect(f).toMatchObject({ isLaw: true, count: 20 })
    expect(f!.bill.id).toBe(law.id)
  })

  it('is null, not a made-up example, when nothing qualifies', async () => {
    await bill()
    expect(await store.featuredLobbying(NOW)).toBeNull()
  })
})

describe('the bill page section', () => {
  const html = async (id: string) => {
    const { default: WhosBehind } = await import('@/components/bills/WhosBehind')
    const b = await prisma.bill.findUniqueOrThrow({ where: { id } })
    return renderToStaticMarkup(await WhosBehind({ bill: b as never }))
      .replace(/<!-- -->/g, '').replace(/&#x27;/g, "'")
  }
  const text = (s: string) => s.replace(/<[^>]+>/g, '')

  it('does not double the title when the stored name already has one', async () => {
    const { sponsorText } = await import('@/lib/seo/billSeo')
    const s = { fullName: 'Rep. Test, Pat [I-VT-At Large]', party: 'I', state: 'VT' }
    expect(sponsorText({ ...s, firstName: 'Pat', lastName: 'Test' }, 'House')).toBe('Rep. Pat Test (I-VT)')
    expect(sponsorText(s, 'House')).toBe('Rep. Test, Pat (I-VT)')
    expect(sponsorText({ ...s, fullName: 'Del. Test, Pat [I-GU-At Large]', state: 'GU' }, 'House')).toBe('Del. Test, Pat (I-GU)')
  })

  it('separates "not checked" from "found none"', async () => {
    const unchecked = text(await html((await bill()).id))
    expect(unchecked).toContain("We haven't checked lobbying filings for this bill yet.")
    const none = text(await html((await bill({ lobbyingFirmCount: 0 })).id))
    expect(none).toContain('We found no lobbying filings that name this bill.')
    expect(unchecked + none).not.toContain('See who lobbied')
  })

  it('says so when it has a count but no names', async () => {
    const page = text(await html((await bill({ lobbyingFirmCount: 7 })).id))
    expect(page).toContain('7 lobbying registrations name this bill.')
    expect(page).toContain("We don't have the names on this page yet.")
  })

  it('names clients, builds in ten rows, and calls a floor a floor', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: many(12), complete: false })
    const page = await html(b.id)
    expect(text(page)).toContain('At least 12 lobbying registrations name this bill, including Client 000 · Client 001 · Client 002.')
    expect(page).toContain('Client 009')
    expect(page).not.toContain('Client 010')
    expect(page).toContain('Show all 12')
  })

  it('never takes a side, or puts a dollar figure on lobbying', async () => {
    const b = await bill()
    await store.saveLobbying(b, { registrations: many(3), complete: true })
    const page = text(await html(b.id))
    expect(page).toContain('not whether they were for or against it')
    expect(page).not.toMatch(/\$\d/)
    expect(page).not.toMatch(/lobbied (for|against)|supports|opposes/i)
  })

  it('shows where the sponsor’s donors work, and that it is not company money', async () => {
    await prisma.representative.create({ data: {
      bioguideId: 'T000001', firstName: 'Pat', lastName: 'Test', fullName: 'Pat Test', party: 'I', state: 'VT',
      chamber: 'House', topEmployers: [{ employer: 'ACME', total: 12000, count: 1 }],
      topEmployersCycle: '2026', topEmployersAt: NOW, termStart: new Date('2025-01-03'),
    } as never })
    const b = await bill({ sponsors: [{ bioguideId: 'T000001', firstName: 'Pat', lastName: 'Test', party: 'I', state: 'VT' }] })
    const page = text(await html(b.id))
    expect(page).toContain('Sponsored by Rep. Pat Test (I-VT).')
    expect(page).toContain('Money from people who work there, not from the organization')
    expect(page).toContain("isn't tied to this bill")
    expect(page).toMatch(/ACME\s*1 donation\s*\$12K/)
  })
})
