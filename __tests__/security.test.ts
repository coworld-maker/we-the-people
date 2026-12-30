/**
 * Attacks on the API routes, run against a real (throwaway, local) database
 * with made-up people. Sign-in, the page cache and every outside service are
 * faked: no email is sent and no AI call is paid for.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'node:crypto'
import { NextRequest } from 'next/server'
import { startTestDb } from './helpers/test-db'

const KEY = 'a'.repeat(64)
const OLD_KEY = 'b'.repeat(64)
process.env.ENCRYPTION_KEY = KEY
process.env.CRON_SECRET = 'test-cron-secret'
process.env.ANTHROPIC_API_KEY = 'test'
process.env.RESEND_API_KEY = 'test'
process.env.CONGRESS_API_KEY = 'test'
process.env.ADMIN_USER_IDS = 'clerk_admin'

// ── Fakes ────────────────────────────────────────────────────────────────────
interface FakeUser { id: string; emails: { address: string; verified: boolean; primary?: boolean }[] }
const session = vi.hoisted(() => ({ user: null as unknown, clerkDeleteFails: false, deleted: [] as string[] }))
const signIn = (u: FakeUser | null) => { session.user = u }

vi.mock('@clerk/nextjs/server', () => {
  const shape = (u: FakeUser) => ({
    id: u.id, firstName: 'Test', lastName: 'Person', createdAt: 0, lastSignInAt: 0,
    primaryEmailAddressId: `e${Math.max(u.emails.findIndex(e => e.primary), 0)}`,
    emailAddresses: u.emails.map((e, i) => ({
      id: `e${i}`, emailAddress: e.address, verification: { status: e.verified ? 'verified' : 'unverified' },
    })),
  })
  return {
    auth: async () => ({ userId: (session.user as FakeUser | null)?.id ?? null }),
    currentUser: async () => (session.user ? shape(session.user as FakeUser) : null),
    clerkClient: async () => ({
      users: {
        getUser: async () => shape(session.user as FakeUser),
        deleteUser: async (id: string) => {
          if (session.clerkDeleteFails) throw Object.assign(new Error('down'), { status: 500 })
          session.deleted.push(id)
        },
      },
    }),
  }
})
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }))

const calls = { ai: 0, email: 0, urls: [] as string[] }
const ANALYSIS = {
  tldr: 'a', problem: 'b', proposal: 'c', impact: 'd',
  pros: [{ title: 'p', description: 'p', category: 'Economy' }],
  cons: [{ title: 'c', description: 'c', category: 'Economy' }], impacts: [],
}
vi.stubGlobal('fetch', async (input: unknown) => {
  const url = String((input as Request)?.url ?? input)
  calls.urls.push(url)
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
  if (url.includes('anthropic.com')) {
    calls.ai++
    await new Promise(r => setTimeout(r, 20))
    return json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ANALYSIS) }] })
  }
  if (url.includes('resend.com')) { calls.email++; return json({ id: 'x' }) }
  return json({ error: 'offline' }, 503)
})

// ── Setup ────────────────────────────────────────────────────────────────────
let db: Awaited<ReturnType<typeof startTestDb>>
let prisma: typeof import('@/lib/prisma').prisma
let Enc: typeof import('@/lib/security/encryption').EncryptionService

beforeAll(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  db = await startTestDb()
  prisma = (await import('@/lib/prisma')).prisma
  Enc = (await import('@/lib/security/encryption')).EncryptionService
}, 60_000)
afterAll(async () => { await db?.stop() })

let n = 0
let ip = 0
beforeEach(async () => {
  signIn(null)
  session.clerkDeleteFails = false
  session.deleted.length = 0
  Object.assign(calls, { ai: 0, email: 0, urls: [] })
  process.env.ENCRYPTION_KEY = KEY
  delete process.env.ENCRYPTION_KEY_PREVIOUS
  ip++
  const tables = await db.db.query<{ t: string }>(`SELECT tablename t FROM pg_tables WHERE schemaname = 'public'`)
  await db.db.exec(`TRUNCATE ${tables.rows.map(r => `"${r.t}"`).join(',')} CASCADE`)
})

const req = (path: string, init: { method?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://test.local${path}`, {
    method: init.method ?? (init.body !== undefined || init.raw !== undefined ? 'POST' : 'GET'),
    headers: { 'x-forwarded-for': `10.0.0.${ip}`, ...init.headers },
    body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  })
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) })
const plainHash = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

async function person(opts: { state?: string; email?: string; username?: string; clerkId?: string; isModerator?: boolean } = {}) {
  const i = ++n
  const email = opts.email ?? `p${i}@example.com`
  const e = Enc.encrypt(email)
  const row = await prisma.user.create({
    data: {
      clerkId: opts.clerkId ?? `clerk_${i}`, emailEncrypted: e.encrypted, emailIv: e.iv, emailTag: e.tag,
      emailHash: plainHash(email), // how every existing production row is stored
      state: opts.state, username: opts.username === undefined ? `user${i}` : opts.username, isModerator: opts.isModerator ?? false,
    },
  })
  return { row, as: { id: row.clerkId, emails: [{ address: email, verified: true }] } as FakeUser, email }
}
const bill = (over: Record<string, unknown> = {}) => prisma.bill.create({
  data: {
    congress: '119', billType: 'HR', billNumber: String(++n), title: `Test bill ${n}`, introducedDate: new Date('2025-02-01'),
    status: 'introduced', originChamber: 'House', sponsors: [], summary: 'An official summary.', ...over,
  },
})
const vote = (userId: string, billId: string, position = 'yes') => prisma.vote.create({ data: { userId, billId, position } })

// ── Accounts ─────────────────────────────────────────────────────────────────
describe('accounts', () => {
  const me = async () => (await import('@/lib/services/userService')).UserService.getCurrentUser()

  it("can't be taken over by adding the victim's unverified email", async () => {
    const victim = await person()
    signIn({ id: 'clerk_attacker', emails: [{ address: victim.email, verified: false }, { address: 'attacker@example.com', verified: true, primary: true }] })
    const got = await me()
    expect(got?.id).not.toBe(victim.row.id)
    expect((await prisma.user.findUnique({ where: { id: victim.row.id } }))?.clerkId).toBe(victim.row.clerkId)
  })

  it('are refused when the only email is unverified', async () => {
    const victim = await person()
    signIn({ id: 'clerk_attacker', emails: [{ address: victim.email, verified: false }] })
    await expect(me()).rejects.toThrow()
    expect((await prisma.user.findUnique({ where: { id: victim.row.id } }))?.clerkId).toBe(victim.row.clerkId)
  })

  it('are still found by a verified email stored under the old plain hash', async () => {
    const old = await person()
    signIn({ id: 'clerk_new', emails: [{ address: old.email, verified: true }] })
    expect((await me())?.id).toBe(old.row.id)
    expect((await prisma.user.findUnique({ where: { id: old.row.id } }))?.emailHash).toBe(Enc.emailHash(old.email))
  })

  it('are created once when another request creates the row first', async () => {
    signIn({ id: 'clerk_first', emails: [{ address: 'first@example.com', verified: true }] })
    // Simulated: PGlite's socket drops the connection after a real duplicate-row error.
    const create = prisma.user.create
    let lost = 0
    prisma.user.create = (async (args: Parameters<typeof create>[0]) => {
      await create(args)
      lost++
      throw Object.assign(new Error('duplicate'), { code: 'P2002' })
    }) as never
    try {
      expect((await me())?.clerkId).toBe('clerk_first')
    } finally {
      prisma.user.create = create
    }
    expect(lost).toBe(1)
    expect(await prisma.user.count()).toBe(1)
  })
})

describe('account deletion', () => {
  const del = async () => (await import('@/app/api/account/delete/route')).POST()

  it('works when others replied to their comments, and removes everything of theirs', async () => {
    const a = await person(), b = await person(), bl = await bill()
    await vote(a.row.id, bl.id)
    await prisma.billVoteAggregate.create({ data: { billId: bl.id, yesCount: 1, totalVotes: 1 } })
    const mine = await prisma.discussion.create({ data: { billId: bl.id, userId: a.row.id, content: 'mine' } })
    const reply = await prisma.discussion.create({ data: { billId: bl.id, userId: b.row.id, content: 'reply', parentId: mine.id } })
    await prisma.contentReport.create({ data: { discussionId: mine.id, reporterId: b.row.id, reason: 'spam' } })
    await prisma.billFollow.create({ data: { userId: a.row.id, billId: bl.id } })
    await prisma.auditLog.create({ data: { userId: a.row.id, eventType: 'X', severity: 'INFO' } })
    const e = Enc.encrypt(a.email)
    await prisma.digestSubscriber.create({ data: {
      emailEncrypted: e.encrypted, emailIv: e.iv, emailTag: e.tag, emailHash: plainHash(a.email), zip: '30301', state: 'GA', unsubToken: 'u' } })

    signIn(a.as)
    expect((await del()).status).toBe(200)
    expect(await prisma.user.count({ where: { id: a.row.id } })).toBe(0)
    expect((await prisma.discussion.findMany()).map(d => [d.id, d.parentId])).toEqual([[reply.id, null]])
    for (const left of [prisma.vote.count(), prisma.contentReport.count(), prisma.billFollow.count(), prisma.auditLog.count(), prisma.digestSubscriber.count()]) {
      expect(await left).toBe(0)
    }
    expect((await prisma.billVoteAggregate.findFirst())?.totalVotes).toBe(0)
    expect(session.deleted).toEqual([a.as.id])
  })

  it("doesn't claim success if the sign-in remains, and can be finished by trying again", async () => {
    const a = await person()
    signIn(a.as)
    session.clerkDeleteFails = true
    expect((await del()).status).toBe(502)
    session.clerkDeleteFails = false
    expect((await del()).status).toBe(200)
    expect(session.deleted).toEqual([a.as.id])
  })
})

it('data export includes the readable text and no internals', async () => {
  const a = await person({ username: 'exporter' }), bl = await bill()
  const r = Enc.encrypt('my private reason')
  await prisma.vote.create({ data: { userId: a.row.id, billId: bl.id, position: 'no', reasoningEncrypted: r.encrypted, reasoningIv: r.iv, reasoningTag: r.tag, ipHash: 'IPHASH' } })
  await prisma.auditLog.create({ data: { userId: a.row.id, eventType: 'X', severity: 'INFO', ipAddressHash: 'IPHASH' } })
  signIn(a.as)
  const text = await (await (await import('@/app/api/account/export/route')).GET()).text()
  for (const s of ['my private reason', 'exporter', a.email]) expect(text).toContain(s)
  for (const s of ['IPHASH', r.encrypted, a.row.emailHash]) expect(text).not.toContain(s)
})

// ── Nobody's vote can be worked out ──────────────────────────────────────────
describe('votes by state', () => {
  async function votesIn(state: string, count: number, billId: string) {
    for (let i = 0; i < count; i++) await vote((await person({ state })).row.id, billId, i === 0 ? 'no' : 'yes')
  }
  const sentiment = async (id: string) =>
    (await (await import('@/app/api/bills/[id]/state-sentiment/route')).GET(req('/'), ctx({ id }))).json()
  const stateApi = async (code: string) =>
    (await (await import('@/app/api/states/[code]/route')).GET(req('/'), ctx({ code }))).json()

  it('are hidden for a state with fewer than five voters', async () => {
    const bl = await bill({ policyArea: 'Health' })
    await votesIn('WY', 1, bl.id)
    await votesIn('GA', 5, bl.id)
    const s = await sentiment(bl.id)
    expect(s.byState).toEqual({ GA: { yes: 4, no: 1, abstain: 0, total: 5 } })
    expect(s.totalVotes).toBe(5) // must not hint at the hidden one
    const wy = await stateApi('WY')
    expect(wy.topBills).toEqual([])
    expect(wy.policyAreas).toEqual([])
    expect((await stateApi('GA')).topBills[0].breakdown.total).toBe(5)
  })

  it("can't be read from the \"voted on in my state\" bill filter", async () => {
    const { BillService } = await import('@/lib/services/billService')
    const bl = await bill()
    await votesIn('WY', 1, bl.id)
    expect((await BillService.getBills({ votedInState: 'WY' })).bills).toHaveLength(0)
    await votesIn('WY', 4, bl.id)
    expect((await BillService.getBills({ votedInState: 'WY' })).bills).toHaveLength(1)
  })

  it('are compared with members stored under the full state name', async () => {
    const bl = await bill()
    await votesIn('GA', 5, bl.id)
    await prisma.representative.create({ data: { bioguideId: 'T000001', firstName: 'T', lastName: 'M', fullName: 'T M', party: 'X', state: 'Georgia', chamber: 'House', termStart: new Date(), committees: [] } })
    await prisma.congressVote.create({ data: { bioguideId: 'T000001', billId: bl.id, position: 'yea', kind: 'passage', chamber: 'House', congress: '119', session: 1, rollNumber: 1, votedAt: new Date() } })
    const res = await (await import('@/app/api/scorecard/[bioguideId]/state-alignment/route')).GET(req('/'), ctx({ bioguideId: 'T000001' }))
    expect(await res.json()).toMatchObject({ stateCode: 'GA', alignmentPct: 100 })
  })
})

describe('voting', () => {
  const route = () => import('@/app/api/votes/route')

  it('stores no IP address, and erases reasoning the member clears', async () => {
    const a = await person(), bl = await bill()
    signIn(a.as)
    const { POST } = await route()
    expect((await POST(req('/', { body: { billId: bl.id, position: 'yes', reasoning: 'because' } }))).status).toBe(200)
    let v = await prisma.vote.findFirstOrThrow()
    expect(v.ipHash).toBeNull()
    expect(v.reasoningEncrypted).toBeTruthy()
    expect((await prisma.auditLog.findFirstOrThrow()).ipAddressHash).toBeNull()
    await POST(req('/', { body: { billId: bl.id, position: 'no' } }))
    expect((await prisma.vote.findFirstOrThrow()).reasoningEncrypted).toBeTruthy()
    await POST(req('/', { body: { billId: bl.id, position: 'no', reasoning: '' } }))
    v = await prisma.vote.findFirstOrThrow()
    expect([v.position, v.reasoningEncrypted]).toEqual(['no', null])
  })

  it('answers bad input with 4xx, never 500', async () => {
    const a = await person()
    signIn(a.as)
    const { POST, DELETE } = await route()
    expect((await POST(req('/', { raw: '{bad' }))).status).toBe(400)
    expect((await POST(req('/', { body: { billId: 'cjld2cjxh0000qzrmn831i7rn', position: 'yes' } }))).status).toBe(404)
    expect((await DELETE(req('/', { method: 'DELETE', raw: '{bad' }))).status).toBe(400)
    expect((await DELETE(req('/', { method: 'DELETE', raw: '{"billId":{"not":"x"}}' }))).status).toBe(400)
    expect((await DELETE(req('/', { method: 'DELETE', raw: '{"billId":"nope"}' }))).status).toBeLessThan(500)
  })
})

// ── Things that cost money or reach other people ─────────────────────────────
describe('AI calls', () => {
  it('members cannot regenerate a stored summary', async () => {
    const a = await person(), bl = await bill({ aiSummary: 'stored', aiAnalyzedAt: new Date('2025-01-01') })
    signIn(a.as)
    const { POST } = await import('@/app/api/bills/[id]/analyze/route')
    for (let i = 0; i < 3; i++) expect((await (await POST(req('/', { body: {} }), ctx({ id: bl.id }))).json()).summary).toBe('stored')
    expect(calls.ai).toBe(0)
  })

  it('simultaneous requests for one bill share a single call', async () => {
    const a = await person(), bl = await bill()
    signIn(a.as)
    const { POST } = await import('@/app/api/bills/[id]/analyze/route')
    const got = await Promise.all([1, 2, 3].map(() => POST(req('/', { body: {} }), ctx({ id: bl.id }))))
    expect(got.map(r => r.status)).toEqual([200, 200, 200])
    expect(calls.ai).toBe(1)
    expect(await prisma.proCon.count()).toBe(2)
  })

  it('one member is cut off after the hourly limit', async () => {
    const a = await person()
    signIn(a.as)
    const { POST } = await import('@/app/api/bills/[id]/analyze/route')
    const codes: number[] = []
    for (let i = 0; i < 17; i++) codes.push((await POST(req('/', { body: {} }), ctx({ id: (await bill()).id }))).status)
    expect(codes.filter(c => c === 200)).toHaveLength(15)
    expect(codes.slice(-2)).toEqual([429, 429])
  })

  it('a member cannot rewrite the stored state map', async () => {
    const a = await person(), bl = await bill({ stateImpacts: { GA: { score: 0.5, reason: 'stored' } } })
    signIn(a.as)
    const res = await (await import('@/app/api/bills/[id]/state-impact/route')).POST(req('/', { body: {} }), ctx({ id: bl.id }))
    expect((await res.json()).stateImpacts.GA.reason).toBe('stored')
    expect(calls.ai).toBe(0)
  })

  it('a fresh summary is not paid for again', async () => {
    const { AIService } = await import('@/lib/services/aiService')
    const bl = await bill({ latestActionDate: new Date('2025-03-01') })
    await AIService.analyzeAndSaveBill(bl.id)
    // The nightly sync rewrites the row without anything having happened to the bill.
    await prisma.bill.update({ where: { id: bl.id }, data: { updatedAt: new Date(Date.now() + 1000) } })
    await AIService.analyzeAndSaveBill(bl.id)
    expect(calls.ai).toBe(1)
    await prisma.bill.update({ where: { id: bl.id }, data: { latestActionDate: new Date(Date.now() + 60_000) } })
    await AIService.analyzeAndSaveBill(bl.id)
    expect(calls.ai).toBe(2)
  })
})

describe('digest sign-up', () => {
  const signUp = async (email: string, from: string) =>
    (await import('@/app/api/digest/subscribe/route')).POST(req('/', { body: { email, zip: '30303' }, headers: { 'x-forwarded-for': from } }))

  it("can't be used to flood someone's inbox from many addresses", async () => {
    for (let i = 0; i < 12; i++) {
      expect((await signUp('target@example.com', `10.9.0.${i}`)).status).toBe(200) // reveals nothing
      await prisma.digestSubscriber.updateMany({ data: { updatedAt: new Date(Date.now() - 3_600_000) } }) // skip the 10-minute wait
    }
    expect(calls.email).toBe(3)
  })

  it('unsubscribing needs a click, not just an opened link', async () => {
    await signUp('reader@example.com', '10.9.1.1')
    const { unsubToken } = await prisma.digestSubscriber.findFirstOrThrow()
    const { GET, POST } = await import('@/app/api/digest/unsubscribe/route')
    const page = await GET(req(`/api/digest/unsubscribe?token=${unsubToken}`))
    expect(await page.text()).toContain('<form method="post"')
    expect(await prisma.digestSubscriber.count()).toBe(1)
    const oneClick = await POST(req(`/api/digest/unsubscribe?token=${unsubToken}`, { raw: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } }))
    expect(oneClick.status).toBe(200)
    expect(await prisma.digestSubscriber.count()).toBe(0)
  })
})

describe('sync and housekeeping routes', () => {
  it('refuse a signed-in member, a wrong secret and a faked Vercel header', async () => {
    const a = await person()
    signIn(a.as)
    const sync = await import('@/app/api/sync/route')
    const maintenance = await import('@/app/api/cron/maintenance/route')
    const digest = await import('@/app/api/cron/digest/route')
    const forged = { 'x-vercel-cron': '1', authorization: 'Bearer undefined', 'x-sync-secret': 'wrong' }
    expect((await sync.POST(req('/', { body: {}, headers: forged }))).status).toBe(401)
    expect((await maintenance.POST(req('/', { body: {}, headers: forged }))).status).toBe(401)
    expect((await digest.GET(req('/', { headers: forged }))).status).toBe(401)
    const alerts = await import('@/app/api/cron/alerts/route')
    expect((await alerts.POST(req('/', { body: {}, headers: forged }))).status).toBe(401)
    expect('GET' in sync).toBe(false)
  })
})

it('every route that takes CRON_SECRET is let past the sign-in check, or the secret never gets there', async () => {
  const { readFileSync, readdirSync } = await import('node:fs')
  const root = new URL('../', import.meta.url)
  const middleware = readFileSync(new URL('middleware.ts', root), 'utf8')
  const guarded = (readdirSync(new URL('app/api/', root), { recursive: true }) as string[])
    .filter(f => f.endsWith('route.ts') && readFileSync(new URL(`app/api/${f}`, root), 'utf8').includes('checkSyncAuth('))
    .map(f => `/api/${f.replace('/route.ts', '')}`)
  expect(guarded.length).toBeGreaterThan(8)
  expect(guarded.filter(p => !middleware.includes(`'${p}'`))).toEqual([])
})

// ── Comments ─────────────────────────────────────────────────────────────────
describe('comments', () => {
  const route = () => import('@/app/api/bills/[id]/discussions/route')

  it('are blocked for slurs, links and bad input', async () => {
    const a = await person(), bl = await bill()
    signIn(a.as)
    const { POST } = await route()
    for (const content of ['you are a faggot', 'see https://spam.example', { $ne: 1 }, 'x']) {
      expect((await POST(req('/', { body: { content } }), ctx({ id: bl.id }))).status, String(content)).toBe(400)
    }
    expect((await POST(req('/', { raw: '{bad' }), ctx({ id: bl.id }))).status).toBe(400)
    expect((await POST(req('/', { body: { content: 'I thank Dick Durbin for this.' } }), ctx({ id: bl.id }))).status).toBe(200)
  })

  it('cannot reply into another bill, or flood the board', async () => {
    const a = await person(), one = await bill(), two = await bill()
    const other = await prisma.discussion.create({ data: { billId: one.id, userId: a.row.id, content: 'on bill one' } })
    signIn(a.as)
    const { POST } = await route()
    expect((await POST(req('/', { body: { content: 'cross post', parentId: other.id } }), ctx({ id: two.id }))).status).toBe(404)
    const codes: number[] = []
    for (let i = 0; i < 12; i++) codes.push((await POST(req('/', { body: { content: `comment ${i}` } }), ctx({ id: two.id }))).status)
    expect(codes.filter(c => c === 200)).toHaveLength(10)
  })

  it('are deleted with everything under them, by moderators only', async () => {
    const mod = await person({ isModerator: true }), a = await person(), bl = await bill()
    const top = await prisma.discussion.create({ data: { billId: bl.id, userId: a.row.id, content: '1' } })
    const mid = await prisma.discussion.create({ data: { billId: bl.id, userId: a.row.id, content: '2', parentId: top.id } })
    await prisma.discussion.create({ data: { billId: bl.id, userId: a.row.id, content: '3', parentId: mid.id } })
    const { DELETE } = await route()
    const remove = () => DELETE(req(`/?commentId=${top.id}`, { method: 'DELETE' }), ctx({ id: bl.id }))
    signIn(a.as)
    expect((await remove()).status).toBe(403)
    signIn(mod.as)
    expect((await remove()).status).toBe(200)
    expect(await prisma.discussion.count()).toBe(0)
    expect((await remove()).status).toBe(404)
  })
})

it('usernames are unique whatever the capitals, "_" is not a wildcard, and slurs are refused', async () => {
  await person({ username: 'JohnQ' }); await person({ username: 'axb' })
  const a = await person()
  signIn(a.as)
  const { POST } = await import('@/app/api/user/username/route')
  const set = async (username: unknown) => (await POST(req('/', { body: { username } }))).status
  expect(await set('johnq')).toBe(409)
  expect(await set('n_i_g_g_e_r')).toBe(400)
  expect(await set({ a: 1 })).toBe(400)
  expect(await set('a_b')).toBe(200)
})

// ── Values in web addresses ──────────────────────────────────────────────────
describe('values in web addresses', () => {
  it("a state can't redirect our Congress.gov request", async () => {
    const { GET } = await import('@/app/api/representatives/route')
    for (const s of ['../../bill/119', 'GA?limit=1&x=', 'ZZ']) {
      expect((await GET(req(`/?state=${encodeURIComponent(s)}`))).status, s).toBe(400)
    }
    expect(calls.urls).toEqual([])
    expect((await GET(req('/?state=ga'))).status).toBe(502) // upstream is down here: say so
  })

  it('nonsense numbers do not cause errors', async () => {
    await bill()
    const bills = await import('@/app/api/bills/route')
    const records = await import('@/app/api/voting-records/route')
    for (const v of ['-5', 'abc', '1e9', '99999999999']) {
      expect((await bills.GET(req(`/?limit=${v}&offset=${v}&year=${v}`))).status, v).toBe(200)
      expect((await records.GET(req(`/?limit=${v}&page=${v}&chamber=${v}`))).status, v).toBe(200)
    }
  })

  it('a wildcard is not a member', async () => {
    const { GET } = await import('@/app/api/scorecard/[bioguideId]/route')
    expect((await GET(req('/'), ctx({ bioguideId: '%' }))).status).toBe(404)
  })

  it('a news link can only be a web address', async () => {
    const { parseRssDocument } = await import('@/lib/api/rss')
    const item = (link: string) => `<item><title>Senate passes bill</title><link>${link}</link></item>`
    const got = parseRssDocument(`<rss>${item('javascript:alert(1)')}${item('https://ok.example/a?b=1&amp;c=2')}</rss>`, { name: 'X', lean: 'center' })
    expect(got.map(a => a.url)).toEqual(['https://ok.example/a?b=1&c=2'])
  })

  it('analytics keeps only known details, trimmed', async () => {
    const { POST } = await import('@/app/api/track/route')
    await POST(req('/', { body: { event: 'nav_click', meta: { label: 'x'.repeat(5000), email: 'a@b.co', nested: { a: 1 } } } }))
    const meta = (await prisma.analyticsEvent.findFirst())?.meta as Record<string, string> | null
    expect(Object.keys(meta ?? {})).toEqual(['label'])
    expect(meta!.label.length).toBeLessThanOrEqual(200)
  })
})

// ── Changing the encryption key ──────────────────────────────────────────────
describe('changing ENCRYPTION_KEY', () => {
  const run = async () => (await (await import('@/app/api/cron/maintenance/route'))
    .POST(req('/', { body: {}, headers: { authorization: 'Bearer test-cron-secret' } }))).json()

  it('moves everything to the new key without losing or re-dating anything', async () => {
    process.env.ENCRYPTION_KEY = OLD_KEY
    const a = await person(), bl = await bill()
    const zip = Enc.encrypt('30301'), why = Enc.encrypt('my reason'), mail = Enc.encrypt('sub@example.com')
    await prisma.user.update({ where: { id: a.row.id }, data: { zipCodeEncrypted: zip.encrypted, zipCodeIv: zip.iv, zipCodeTag: zip.tag } })
    await prisma.vote.create({ data: { userId: a.row.id, billId: bl.id, position: 'yes', ipHash: 'old', reasoningEncrypted: why.encrypted, reasoningIv: why.iv, reasoningTag: why.tag } })
    const when = new Date(Date.now() - 5 * 86_400_000)
    await prisma.digestSubscriber.create({ data: { emailEncrypted: mail.encrypted, emailIv: mail.iv, emailTag: mail.tag, emailHash: plainHash('sub@example.com'), zip: '30301', state: 'GA', unsubToken: 'u', confirmToken: 'c', updatedAt: when } })

    process.env.ENCRYPTION_KEY = KEY
    process.env.ENCRYPTION_KEY_PREVIOUS = OLD_KEY
    // Mid-change, the member still signs in to the same account.
    signIn({ id: 'clerk_moved', emails: [{ address: a.email, verified: true }] })
    expect((await (await import('@/lib/services/userService')).UserService.getCurrentUser())?.id).toBe(a.row.id)

    const first = await run()
    expect(first).toMatchObject({ complete: true, safeToRemovePreviousKey: false, users: { reencrypted: 1 }, subscribers: { reencrypted: 1, rehashed: 1 }, votes: { reencrypted: 1 } })
    expect((await run()).safeToRemovePreviousKey).toBe(true)

    delete process.env.ENCRYPTION_KEY_PREVIOUS
    const u = await prisma.user.findFirstOrThrow(), s = await prisma.digestSubscriber.findFirstOrThrow(), v = await prisma.vote.findFirstOrThrow()
    expect(Enc.decrypt({ encrypted: u.emailEncrypted, iv: u.emailIv, tag: u.emailTag })).toBe(a.email)
    expect(Enc.decrypt({ encrypted: u.zipCodeEncrypted!, iv: u.zipCodeIv!, tag: u.zipCodeTag! })).toBe('30301')
    expect(Enc.decrypt({ encrypted: v.reasoningEncrypted!, iv: v.reasoningIv!, tag: v.reasoningTag! })).toBe('my reason')
    expect(s.emailHash).toBe(Enc.emailHash('sub@example.com'))
    expect(s.updatedAt).toEqual(when)
    expect(v.ipHash).toBeNull()
  })

  it('leaves a row alone when neither key opens it, and says the old key is still needed', async () => {
    process.env.ENCRYPTION_KEY = 'c'.repeat(64)
    const a = await person()
    process.env.ENCRYPTION_KEY = KEY
    expect(await run()).toMatchObject({ safeToRemovePreviousKey: false, users: { failed: 1 } })
    expect((await prisma.user.findFirstOrThrow()).emailEncrypted).toBe(a.row.emailEncrypted)
  })

  it('housekeeping deletes only what is past its date', async () => {
    const day = 86_400_000
    for (const [eventType, age] of [['old', 370], ['new', 300]] as const) {
      await prisma.auditLog.create({ data: { eventType, severity: 'INFO', timestamp: new Date(Date.now() - age * day) } })
    }
    for (const [i, age, confirmed] of [[1, 40, false], [2, 40, true], [3, 5, false]] as const) {
      const e = Enc.encrypt(`s${i}@example.com`)
      await prisma.digestSubscriber.create({ data: {
        emailEncrypted: e.encrypted, emailIv: e.iv, emailTag: e.tag, emailHash: Enc.emailHash(`s${i}@example.com`), zip: String(i), state: 'GA', unsubToken: `u${i}`,
        confirmedAt: confirmed ? new Date() : null, updatedAt: new Date(Date.now() - age * day) } })
    }
    expect((await run()).deleted).toMatchObject({ auditLogs: 1, unconfirmedSignups: 1 })
    expect((await prisma.auditLog.findMany()).map(l => l.eventType)).toEqual(['new'])
    expect((await prisma.digestSubscriber.findMany({ orderBy: { zip: 'asc' } })).map(s => s.zip)).toEqual(['2', '3'])
  })
})

it('the new migrations run twice, and leave no table open to the public Supabase API', async () => {
  const { readFileSync } = await import('node:fs')
  const sql = (name: string) => readFileSync(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8')
  for (let i = 0; i < 2; i++) {
    await db.db.exec(sql('20261226000000_add_rate_limit'))
    await db.db.exec(sql('20261226010000_enable_rls_everywhere'))
    await db.db.exec(sql('20261230000000_alerts'))
  }
  const open = await db.db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity`)
  expect(open.rows).toEqual([])
  await person() // the owner still reads and writes
  expect(await prisma.user.count()).toBe(1)
})

it('usage limits fall back to a count in memory when the table is missing', async () => {
  const { takeShared } = await import('@/lib/rate-limit')
  await db.db.exec('ALTER TABLE "RateLimit" RENAME TO "RateLimitGone"')
  try {
    const limit = { name: 'fallback-test', max: 2, windowMs: 60_000 }
    expect([await takeShared(limit, 'a'), await takeShared(limit, 'a'), await takeShared(limit, 'a')]).toEqual([true, true, false])
  } finally {
    await db.db.exec('ALTER TABLE "RateLimitGone" RENAME TO "RateLimit"')
  }
})
