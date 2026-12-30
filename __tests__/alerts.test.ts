/**
 * Alerts in the bell: who gets one, for what, and never twice. Runs against a
 * real (throwaway, local) database with made-up people.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { startTestDb } from './helpers/test-db'
import { lookupZip } from '@/lib/data/zip-lookup'
import { congressForDate } from '@/lib/bill-status'
import { voteDay } from '@/lib/data/repVotes'

process.env.ENCRYPTION_KEY = 'a'.repeat(64)
process.env.CRON_SECRET = 'test-cron-secret'

const session = vi.hoisted(() => ({ clerkId: null as string | null }))
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: session.clerkId }),
  currentUser: async () => (session.clerkId ? { id: session.clerkId, emailAddresses: [], primaryEmailAddressId: null } : null),
}))

let db: Awaited<ReturnType<typeof startTestDb>>
let prisma: typeof import('@/lib/prisma').prisma
let runAlerts: typeof import('@/lib/data/alerts').runAlerts
let Enc: typeof import('@/lib/security/encryption').EncryptionService

beforeAll(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  db = await startTestDb()
  prisma = (await import('@/lib/prisma')).prisma
  runAlerts = (await import('@/lib/data/alerts')).runAlerts
  Enc = (await import('@/lib/security/encryption')).EncryptionService
}, 60_000)
afterAll(async () => { await db?.stop() })

const DAY = 86_400_000
const now = new Date()
const ago = (days: number) => new Date(now.getTime() - days * DAY)
const congress = String(congressForDate(now))
let n = 0

beforeEach(async () => {
  session.clerkId = null
  const tables = await db.db.query<{ t: string }>(`SELECT tablename t FROM pg_tables WHERE schemaname = 'public'`)
  await db.db.exec(`TRUNCATE ${tables.rows.map(r => `"${r.t}"`).join(',')} CASCADE`)
})

// Georgia kept its map for 2027, so these hold on either side of Jan 3.
const georgia = Array.from({ length: 1999 }, (_, i) => String(30001 + i)).map(z => lookupZip(z)).filter(z => z !== null)
const ONE = georgia.find(z => z.matches.length === 1)!
const MANY = georgia.find(z => z.matches.length > 1 && !z.crossState)!

async function person(opts: { state?: string; zip?: string; place?: string } = {}) {
  const i = ++n
  const e = Enc.encrypt(`p${i}@example.com`)
  const z = opts.zip ? Enc.encrypt(opts.zip) : null
  return prisma.user.create({ data: {
    clerkId: `clerk_${i}`, emailEncrypted: e.encrypted, emailIv: e.iv, emailTag: e.tag, emailHash: `h${i}`,
    state: opts.state, alertPlace: opts.place,
    zipCodeEncrypted: z?.encrypted, zipCodeIv: z?.iv, zipCodeTag: z?.tag,
  } })
}
const bill = (over: Record<string, unknown> = {}) => prisma.bill.create({ data: {
  congress, billType: 'HR', billNumber: String(++n), title: `Test bill ${n}`, introducedDate: ago(200),
  status: 'in_committee', originChamber: 'House', sponsors: [], latestActionDate: ago(1), latestActionText: 'Some action.', ...over,
} })
const firstYear = 1789 + 2 * (Number(congress) - 1) // someone new, as in every real roster
async function member(chamber: 'Senate' | 'House', name: string, district: string | null = null, state = 'Georgia', firstYearInChamber = firstYear) {
  const bioguideId = `T${String(++n).padStart(6, '0')}`
  await prisma.representative.create({ data: {
    bioguideId, firstName: name, lastName: 'X', fullName: `${name} X`, party: 'D', state, district, chamber, firstYearInChamber, termStart: ago(400), committees: [],
  } })
  return bioguideId
}
const castVote = (bioguideId: string, billId: string, over: Record<string, unknown> = {}) => prisma.congressVote.create({ data: {
  bioguideId, billId, position: 'yea', votedAt: ago(1), chamber: 'House', congress, session: 2, rollNumber: 1,
  question: 'On Passage', kind: 'passage', ...over,
} })
const follow = (userId: string, billId: string, seenStatus: string | null) => prisma.billFollow.create({ data: { userId, billId, seenStatus } })
const alerts = () => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } })

const req = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://test.local${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: init.headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })

describe('bills you follow', () => {
  it('says what happened, once, however often the job runs', async () => {
    const u = await person()
    const b = await bill({ status: 'passed_chamber', latestActionText: 'Received in the Senate.', title: 'To help people.' })
    await follow(u.id, b.id, 'in_committee')
    await runAlerts({ now })
    await runAlerts({ now })
    const [a, ...rest] = await alerts()
    expect(rest).toEqual([])
    expect(a).toMatchObject({ userId: u.id, billId: b.id, type: 'bill_status', read: false, title: `H.R. ${b.billNumber} passed the House` })
    expect(a.message).toContain('To help people')
    expect(a.message).toContain('“Received in the Senate.”')
  })

  it('sends only one if an earlier run stopped before saving its place', async () => {
    const u = await person(), b = await bill({ status: 'enacted' })
    await follow(u.id, b.id, 'passed_both')
    await runAlerts({ now })
    await prisma.billFollow.updateMany({ data: { seenStatus: 'passed_both' } })
    await runAlerts({ now })
    expect(await alerts()).toHaveLength(1)
  })

  it.each([
    ['failed', 'HR', 'House', 'failed a vote or was set aside'],
    ['passed_chamber', 'S', 'Senate', 'passed the Senate'],
    ['passed_chamber', 'HRES', 'House', 'was adopted by the House'],
    ['passed_both', 'HR', 'House', 'passed both the House and Senate'],
    ['enacted', 'HR', 'House', 'became law'],
  ])('%s %s from the %s: "%s"', async (status, billType, originChamber, words) => {
    const u = await person(), b = await bill({ status, billType, originChamber })
    await follow(u.id, b.id, 'in_committee')
    await runAlerts({ now })
    expect((await alerts())[0].title).toContain(words)
  })

  it('skips committee steps, old news, and going backwards, but remembers them', async () => {
    const u = await person()
    const step = await bill({ status: 'reported' })
    const old = await bill({ status: 'enacted', latestActionDate: ago(9) })
    const back = await bill({ status: 'passed_chamber' }) // a corrected record, not an event
    await follow(u.id, step.id, 'in_committee')
    await follow(u.id, old.id, 'passed_both')
    await follow(u.id, back.id, 'enacted')
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
    const seen = await prisma.billFollow.findMany()
    expect(seen.map(f => f.seenStatus).sort()).toEqual(['enacted', 'passed_chamber', 'reported'])
  })

  it('a follow from before alerts existed starts from today instead of announcing the past', async () => {
    const u = await person(), b = await bill({ status: 'enacted' })
    await follow(u.id, b.id, null)
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
    expect((await prisma.billFollow.findFirstOrThrow()).seenStatus).toBe('enacted')
  })

  it('says so when the other chamber votes down a bill that passed the first, though its status stays put', async () => {
    const u = await person()
    const b = await bill({ status: 'passed_chamber', latestActionText: 'Failed of passage in Senate by Yea-Nay Vote. 45 - 52.' })
    await follow(u.id, b.id, 'passed_chamber')
    await runAlerts({ now })
    await runAlerts({ now })
    expect((await alerts()).map(a => a.title)).toEqual([`H.R. ${b.billNumber} failed a vote or was set aside`])

    // It then moves on: no alert for the step back to "passed one chamber", one for the law.
    await prisma.bill.update({ where: { id: b.id }, data: { latestActionText: 'Motion to reconsider entered in Senate.' } })
    await runAlerts({ now })
    expect(await alerts()).toHaveLength(1)
    await prisma.bill.update({ where: { id: b.id }, data: { status: 'enacted', latestActionText: 'Became Public Law.' } })
    await runAlerts({ now })
    expect((await alerts()).map(a => a.title).at(-1)).toContain('became law')
  })

  it('pressing Follow records where the bill stands', async () => {
    const u = await person(), b = await bill({ status: 'passed_chamber' })
    session.clerkId = u.clerkId
    const { POST } = await import('@/app/api/bills/follow/route')
    expect(await (await POST(req('/', { body: { billId: b.id } }))).json()).toEqual({ following: true })
    expect((await prisma.billFollow.findFirstOrThrow()).seenStatus).toBe('passed_chamber')
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
  })
})

describe('your representatives', () => {
  async function delegation() {
    const [one, two] = MANY.matches
    const senators = [await member('Senate', 'Ann'), await member('Senate', 'Bo')]
    const mine = await member('House', 'Cy', one.district), other = await member('House', 'Di', two.district)
    return { one, two, senators, mine, other }
  }

  it('puts both senators in one alert, with how each voted and the date', async () => {
    const { senators } = await delegation()
    const u = await person({ zip: MANY.zip, place: 'GA' }), b = await bill({ billType: 'S', originChamber: 'Senate' })
    const votedAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1))
    await castVote(senators[0], b.id, { chamber: 'Senate', votedAt, question: 'On Passage of the Bill' })
    await castVote(senators[1], b.id, { chamber: 'Senate', votedAt, question: 'On Passage of the Bill', position: 'not_voting' })
    await runAlerts({ now })
    await runAlerts({ now })
    const all = await alerts()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ userId: u.id, billId: b.id, type: 'rep_vote', title: `How your senators voted on S. ${b.billNumber}` })
    expect(all[0].message).toContain('Ann X voted Yes to pass')
    expect(all[0].message).toContain('Bo X didn’t vote')
    expect(all[0].message).toContain(votedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }))
  })

  it('never sends procedural or unclassified votes, or votes over three days old', async () => {
    const { senators } = await delegation()
    await person({ zip: MANY.zip, place: 'GA' })
    const b = await bill()
    await castVote(senators[0], b.id, { chamber: 'Senate', rollNumber: 1, kind: 'procedural' })
    await castVote(senators[0], b.id, { chamber: 'Senate', rollNumber: 2, kind: null })
    await castVote(senators[0], b.id, { chamber: 'Senate', rollNumber: 3, votedAt: ago(5) })
    await castVote(senators[0], b.id, { chamber: 'Senate', rollNumber: 4, votedAt: null })
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
  })

  it('never guesses a House member', async () => {
    const { one, mine, other } = await delegation()
    const b = await bill()
    await castVote(mine, b.id)
    await castVote(other, b.id)
    const picked = await person({ state: 'FL', zip: MANY.zip, place: `GA-${one.district}` }) // last map click: Florida
    await person({ zip: MANY.zip, place: 'GA' })          // several districts, none picked
    await person({ place: `GA-${one.district}` })         // a place left behind without its ZIP
    await person({ zip: MANY.zip, place: 'GA-99' })       // a district the ZIP isn't in
    await person()                                        // nothing at all
    await runAlerts({ now })
    const all = await alerts()
    expect(all.map(a => a.userId)).toEqual([picked.id])
    expect(all[0].title).toBe(`How your representative voted on H.R. ${b.billNumber}`)
    expect(all[0].message).toContain('Cy X voted Yes')
    expect(all[0].message).not.toContain('Di X')
  })

  it('someone who only clicked a state on the map gets no vote alerts, not that state’s senators', async () => {
    const { senators } = await delegation()
    await person({ state: 'GA' })
    await castVote(senators[0], (await bill()).id, { chamber: 'Senate' })
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
  })

  it('a House member who moved to the Senate isn’t everyone’s representative', async () => {
    const moved = await member('Senate', 'Ann')
    await member('House', 'Cy', ONE.matches[0].district)
    await person({ zip: ONE.zip, place: `GA-${ONE.matches[0].district}` })
    await castVote(moved, (await bill()).id) // their House vote from last week
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
  })

  it('around Jan 3, a House vote is never matched across two Congresses', async () => {
    const place = `GA-${ONE.matches[0].district}`
    const returning = await member('House', 'Cy', ONE.matches[0].district, 'Georgia', firstYear - 4)
    await person({ zip: ONE.zip, place })
    const b = await bill()
    await castVote(returning, b.id)
    // Nobody new yet: the roster is still the last Congress's.
    await runAlerts({ now })
    expect(await alerts()).toEqual([])
    // The roster is updated; the last Congress's votes stop matching instead.
    await member('House', 'New', '99')
    await castVote(returning, b.id, { congress: String(Number(congress) - 1), rollNumber: 2 })
    await runAlerts({ now })
    expect((await alerts()).map(a => a.dedupeKey)).toEqual([`vote:house:${congress}:2:1`])
  })

  it('a ZIP in one district needs no pick; one it can’t read is counted, and the rest still go out', async () => {
    const mine = await member('House', 'Cy', ONE.matches[0].district)
    const b = await bill()
    await castVote(mine, b.id)
    const broken = await person({ zip: ONE.zip, place: 'GA' })
    await prisma.user.update({ where: { id: broken.id }, data: { zipCodeTag: '00'.repeat(16) } })
    const fine = await person({ zip: ONE.zip, place: 'GA' })
    const r = await runAlerts({ now })
    expect((await alerts()).map(a => a.userId)).toEqual([fine.id])
    expect(r.unreadableZips).toBe(1)
  })

  it('never mentions how the reader voted', async () => {
    const { senators } = await delegation()
    const u = await person({ zip: MANY.zip, place: 'GA' }), b = await bill()
    await prisma.vote.create({ data: { userId: u.id, billId: b.id, position: 'no' } })
    await castVote(senators[0], b.id, { chamber: 'Senate' })
    await runAlerts({ now })
    const [a] = await alerts()
    expect(a.title).toBe(`How your senator voted on H.R. ${b.billNumber}`)
    expect(`${a.title} ${a.message}`).not.toMatch(/\byou voted|your vote|agree/i)
  })
})

it('an evening House vote keeps its Washington date; a Senate date is a plain day', () => {
  expect(voteDay(new Date('2026-12-09T00:09:00Z'), 'House')).toBe('Dec 8, 2026')
  expect(voteDay(new Date('2026-12-07T00:00:00Z'), 'Senate')).toBe('Dec 7, 2026')
  expect(voteDay(null, 'House')).toBe('')
})

describe('the daily job', () => {
  const call = async (path = '/api/cron/alerts', headers: Record<string, string> = { authorization: 'Bearer test-cron-secret' }) =>
    (await import('@/app/api/cron/alerts/route')).POST(req(path, { method: 'POST', headers }))

  it('needs the secret', async () => {
    expect((await call('/', {})).status).toBe(401)
    expect((await call('/', { authorization: 'Bearer wrong', 'x-vercel-cron': '1' })).status).toBe(401)
  })

  it('a dry run writes nothing and names nobody; the real run then sends the same number', async () => {
    const u = await person(), b = await bill({ status: 'enacted' })
    await follow(u.id, b.id, 'passed_both')
    const dry = await call('/api/cron/alerts?dry=1')
    const text = await dry.text()
    expect(JSON.parse(text)).toMatchObject({ dryRun: true, billAlerts: 1, voteAlerts: 0 })
    expect(text).toContain('became law')
    for (const secret of [u.id, u.clerkId, u.emailEncrypted]) expect(text).not.toContain(secret)
    expect(await alerts()).toEqual([])
    expect((await prisma.billFollow.findFirstOrThrow()).seenStatus).toBe('passed_both')
    expect(await (await call()).json()).toMatchObject({ dryRun: false, billAlerts: 1, voteAlerts: 0 })
    expect(await (await call()).json()).toMatchObject({ billAlerts: 0, voteAlerts: 0 })
    expect(await alerts()).toHaveLength(1)
  })
})

describe('the ZIP setting', () => {
  const route = () => import('@/app/api/account/zip/route')
  const save = async (body: unknown) => (await route()).POST(req('/', { body }))
  const row = () => prisma.user.findFirstOrThrow()

  it('needs a sign-in', async () => {
    expect((await save({ zip: ONE.zip })).status).toBe(401)
    expect((await (await route()).GET()).status).toBe(401)
    expect((await (await route()).DELETE()).status).toBe(401)
  })

  it('stores the ZIP encrypted, leaves the dashboard’s state alone, reads it back and removes it', async () => {
    session.clerkId = (await person({ state: 'NY' })).clerkId
    expect((await save({ zip: ONE.zip })).status).toBe(200)
    const u = await row()
    expect(u).toMatchObject({ state: 'NY', alertPlace: `GA-${ONE.matches[0].district}` })
    expect(Enc.decrypt({ encrypted: u.zipCodeEncrypted!, iv: u.zipCodeIv!, tag: u.zipCodeTag! })).toBe(ONE.zip)
    expect(u.zipCodeEncrypted).not.toContain(ONE.zip)
    const back = await (await (await route()).GET()).json()
    expect(back).toMatchObject({ zip: ONE.zip, state: 'GA', district: ONE.matches[0].district })
    expect((await (await route()).DELETE()).status).toBe(200)
    expect(await row()).toMatchObject({ zipCodeEncrypted: null, zipCodeIv: null, zipCodeTag: null, alertPlace: null, state: 'NY' })
    expect(await (await (await route()).GET()).json()).toEqual({ zip: null, state: null, district: null })
  })

  it('asks when the ZIP covers several districts, and saves nothing until told', async () => {
    session.clerkId = (await person()).clerkId
    const asked = await save({ zip: MANY.zip })
    expect(asked.status).toBe(200)
    expect(await asked.json()).toEqual({ saved: false, options: MANY.matches })
    expect((await row()).zipCodeEncrypted).toBeNull()

    const pick = MANY.matches[1]
    expect(await (await save({ zip: MANY.zip, ...pick })).json()).toMatchObject({ saved: true, district: pick.district })
    expect((await row()).alertPlace).toBe(`GA-${pick.district}`)
  })

  it('refuses nonsense', async () => {
    session.clerkId = (await person()).clerkId
    for (const body of [{}, null, { zip: 'abcde' }, { zip: 30303 }, { zip: '00000' }, { zip: MANY.zip, state: 'GA', district: '99' }]) {
      expect((await save(body)).status, JSON.stringify(body)).toBe(400)
    }
    expect((await row()).zipCodeEncrypted).toBeNull()
  })

  it('can cover the senators only, and refuses places with no vote in Congress', async () => {
    session.clerkId = (await person()).clerkId
    expect(await (await save({ zip: MANY.zip, senatorsOnly: true })).json()).toMatchObject({ saved: true, state: 'GA', district: null })
    for (const zip of ['20001', '00901']) expect((await save({ zip })).status, zip).toBe(400)
    expect((await row()).alertPlace).toBe('GA')
  })

  it('the state map still works for someone who saved a ZIP, without moving their alerts', async () => {
    const { POST } = await import('@/app/api/user/state/route')
    const u = await person({ state: 'GA', zip: MANY.zip, place: 'GA' })
    session.clerkId = u.clerkId
    expect(await (await POST(req('/', { body: { state: 'FL' } }))).json()).toEqual({ ok: true, state: 'FL' })
    expect(await row()).toMatchObject({ state: 'FL', alertPlace: 'GA', zipCodeEncrypted: u.zipCodeEncrypted })
  })
})

describe('the bell', () => {
  const api = () => import('@/app/api/notifications/route')
  const add = (userId: string, count: number, over: Record<string, unknown> = {}) => prisma.notification.createMany({
    data: Array.from({ length: count }, (_, i) => ({ userId, type: 'rep_vote', title: `t${i}`, message: 'm', createdAt: ago(1), ...over })),
  })

  it('marks only what it showed as read, and shows the rest next time', async () => {
    const u = await person()
    session.clerkId = u.clerkId
    await add(u.id, 55)
    await add(u.id, 5, { read: true, createdAt: now })
    const first = await (await (await api()).GET()).json()
    expect(first).toMatchObject({ unreadCount: 55 })
    expect(first.notifications.filter((x: { read: boolean }) => !x.read)).toHaveLength(50)
    const ids = first.notifications.map((x: { id: string }) => x.id)
    expect((await (await api()).PATCH(req('/', { method: 'PATCH', body: { ids } }))).status).toBe(200)
    expect(await (await (await api()).GET()).json()).toMatchObject({ unreadCount: 5 })
  })

  it('can’t mark someone else’s, and refuses nonsense', async () => {
    const other = await person()
    await add(other.id, 1)
    session.clerkId = (await person()).clerkId
    const [theirs] = await alerts()
    await (await api()).PATCH(req('/', { method: 'PATCH', body: { ids: [theirs.id] } }))
    expect((await alerts())[0].read).toBe(false)
    for (const body of [{}, { ids: 'x' }, { ids: [1] }, { ids: Array(51).fill('x') }]) {
      expect((await (await api()).PATCH(req('/', { method: 'PATCH', body }))).status).toBe(400)
    }
  })
})
