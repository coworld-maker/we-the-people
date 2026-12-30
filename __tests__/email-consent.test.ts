/**
 * The weekly email goes only to members who said yes. Runs against a real
 * (throwaway, local) database with made-up people; no email leaves the machine.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { startTestDb } from './helpers/test-db'

process.env.ENCRYPTION_KEY = 'a'.repeat(64)
process.env.CRON_SECRET = 'test-cron-secret'

const ADDRESS = 'member@example.com'
const sent = vi.hoisted(() => [] as string[])
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'clerk_1' }),
  currentUser: async () => ({
    id: 'clerk_1', firstName: 'Test', lastName: null, primaryEmailAddressId: 'e1',
    emailAddresses: [{ id: 'e1', emailAddress: 'member@example.com', verification: { status: 'verified' } }],
  }),
}))
vi.mock('@/lib/email', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/email')>()),
  sendEmail: async ({ to }: { to: string }) => { sent.push(to); return true },
}))

let db: Awaited<ReturnType<typeof startTestDb>>
let prisma: typeof import('@/lib/prisma').prisma
let signIn: () => Promise<unknown>
let prefs: typeof import('@/app/api/account/email-preferences/route')
let digest: typeof import('@/app/api/cron/digest/route')

beforeAll(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  db = await startTestDb()
  prisma = (await import('@/lib/prisma')).prisma
  const { UserService } = await import('@/lib/services/userService')
  signIn = () => UserService.getCurrentUser()
  prefs = await import('@/app/api/account/email-preferences/route')
  digest = await import('@/app/api/cron/digest/route')
}, 60_000)
afterAll(async () => { await db?.stop() })

beforeEach(async () => {
  sent.length = 0
  await db.db.exec('TRUNCATE "User" CASCADE')
  await signIn()
})

const me = () => prisma.user.findUniqueOrThrow({ where: { clerkId: 'clerk_1' } })
const choose = (on: unknown) => prefs.POST(new Request('https://test.local/api/account/email-preferences', {
  method: 'POST', body: JSON.stringify({ emailNotifications: on }),
}))
async function runDigest() {
  const res = await digest.GET(new NextRequest('https://test.local/api/cron/digest', {
    headers: { authorization: 'Bearer test-cron-secret' },
  }))
  expect(res.status).toBe(200)
}

it('a new account is not signed up, and gets no email', async () => {
  expect(await me()).toMatchObject({ emailNotifications: false, emailChoiceAt: null })
  await runDigest()
  expect(sent).toEqual([])
})

it('yes turns it on and records when', async () => {
  expect((await choose(true)).status).toBe(200)
  const user = await me()
  expect(user.emailNotifications).toBe(true)
  expect(user.emailChoiceAt).toBeInstanceOf(Date)
  await runDigest()
  expect(sent).toEqual([ADDRESS])
})

it('no is recorded too, so the dashboard stops asking', async () => {
  await choose(false)
  const user = await me()
  expect(user.emailNotifications).toBe(false)
  expect(user.emailChoiceAt).toBeInstanceOf(Date)
  await runDigest()
  expect(sent).toEqual([])
})

it('an unclear answer changes nothing', async () => {
  expect((await choose('yes')).status).toBe(400)
  expect(await me()).toMatchObject({ emailNotifications: false, emailChoiceAt: null })
})

it('the migration turns off accounts that never chose, and a re-run keeps a yes', async () => {
  const sql = readFileSync(path.resolve(__dirname, '../prisma/migrations/20261230010000_email_choice/migration.sql'), 'utf8')
  // The live table as it was: on by default, no record of a choice.
  await db.db.exec(`ALTER TABLE "User" DROP COLUMN "emailChoiceAt", ALTER COLUMN "emailNotifications" SET DEFAULT true;
    UPDATE "User" SET "emailNotifications" = true`)
  await db.db.exec(sql)
  expect(await me()).toMatchObject({ emailNotifications: false, emailChoiceAt: null })

  await choose(true)
  await db.db.exec(sql)
  expect((await me()).emailNotifications).toBe(true)
})
