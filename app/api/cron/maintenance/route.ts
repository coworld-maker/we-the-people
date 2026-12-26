import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { EncryptionService, type EncryptedData } from '@/lib/security/encryption'

export const maxDuration = 60

const DAY = 24 * 3_600_000
const PAGE = 500
const BUDGET_MS = 45_000

interface Tally {
  checked: number
  /** Rewritten with the current key. */
  reencrypted: number
  /** Email lookup values moved to the keyed hash. */
  rehashed: number
  /** Opened by neither key, or the write failed. Left as it was. */
  failed: number
  /** Two rows for one email; needs a person to look. */
  conflicts: number
}
const tally = (): Tally => ({ checked: 0, reencrypted: 0, rehashed: 0, failed: 0, conflicts: 0 })

/**
 * The value written with the current key, or null if it already is.
 * Throws if neither key opens it.
 */
function upgrade(data: EncryptedData): { data: EncryptedData; text: string } | null {
  if (EncryptionService.isCurrent(data)) return null
  const text = EncryptionService.decrypt(data)
  return { data: EncryptionService.encrypt(text), text }
}

/**
 * POST — nightly housekeeping (CRON_SECRET). Safe to run any number of times.
 *
 * 1. Deletes what we said we wouldn't keep: audit logs over 12 months old (the
 *    privacy policy's limit), sign-ups never confirmed within 30 days, IP
 *    hashes from before we stopped storing them, and expired usage counters.
 * 2. Moves stored data to the current ENCRYPTION_KEY and email lookups to the
 *    keyed hash. After a key change, ENCRYPTION_KEY_PREVIOUS can be removed
 *    once this reports `safeToRemovePreviousKey: true`.
 *
 * A row is only rewritten if it is unchanged since it was read (its IV is new
 * on every write), and `updatedAt` is kept: digest confirmation links expire by it.
 */
export async function POST(req: Request) {
  if (!checkSyncAuth(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const started = Date.now()
  const outOfTime = () => Date.now() - started > BUDGET_MS
  const ago = (days: number) => new Date(started - days * DAY)

  const deleted = {
    auditLogs: (await prisma.auditLog.deleteMany({ where: { timestamp: { lt: ago(365) } } })).count,
    unconfirmedSignups: (await prisma.digestSubscriber.deleteMany({
      where: { confirmedAt: null, updatedAt: { lt: ago(30) } },
    })).count,
    usageCounters: await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } })
      .then(r => r.count, () => null), // null: the table isn't there yet
    ipHashes:
      (await prisma.$executeRaw`UPDATE "Vote" SET "ipHash" = NULL WHERE "ipHash" IS NOT NULL`) +
      (await prisma.$executeRaw`UPDATE "AuditLog" SET "ipAddressHash" = NULL WHERE "ipAddressHash" IS NOT NULL`),
  }

  let complete = true
  /** Walks a table in id order until done or out of time. */
  async function walk<T extends { id: string }>(
    t: Tally, page: (after: string) => Promise<T[]>, each: (row: T) => Promise<void>,
  ) {
    for (let after = ''; ;) {
      const rows = await page(after)
      for (const row of rows) {
        if (outOfTime()) { complete = false; return }
        t.checked++
        try {
          await each(row)
        } catch (e) {
          if ((e as { code?: string })?.code === 'P2002') t.conflicts++
          else t.failed++
          console.error(`[maintenance] ${row.id} not upgraded:`, (e as Error)?.message?.slice(0, 200))
        }
      }
      if (rows.length < PAGE) return
      after = rows[rows.length - 1].id
    }
  }

  const users = tally()
  await walk(users, after => prisma.user.findMany({
    where: { id: { gt: after } }, orderBy: { id: 'asc' }, take: PAGE,
    select: {
      id: true, emailEncrypted: true, emailIv: true, emailTag: true, emailHash: true,
      zipCodeEncrypted: true, zipCodeIv: true, zipCodeTag: true, updatedAt: true,
    },
  }), async u => {
    const stored = { encrypted: u.emailEncrypted, iv: u.emailIv, tag: u.emailTag }
    const email = upgrade(stored)
    const emailHash = EncryptionService.emailHash(email?.text ?? EncryptionService.decrypt(stored))
    const zip = u.zipCodeEncrypted && u.zipCodeIv && u.zipCodeTag
      ? upgrade({ encrypted: u.zipCodeEncrypted, iv: u.zipCodeIv, tag: u.zipCodeTag }) : null
    if (!email && !zip && emailHash === u.emailHash) return
    const { count } = await prisma.user.updateMany({
      where: { id: u.id, emailIv: u.emailIv, zipCodeIv: u.zipCodeIv },
      data: {
        emailHash, updatedAt: u.updatedAt,
        ...(email && { emailEncrypted: email.data.encrypted, emailIv: email.data.iv, emailTag: email.data.tag }),
        ...(zip && { zipCodeEncrypted: zip.data.encrypted, zipCodeIv: zip.data.iv, zipCodeTag: zip.data.tag }),
      },
    })
    if (email || zip) users.reencrypted += count
    if (emailHash !== u.emailHash) users.rehashed += count
  })

  const subscribers = tally()
  await walk(subscribers, after => prisma.digestSubscriber.findMany({
    where: { id: { gt: after } }, orderBy: { id: 'asc' }, take: PAGE,
    select: { id: true, emailEncrypted: true, emailIv: true, emailTag: true, emailHash: true, updatedAt: true },
  }), async s => {
    const stored = { encrypted: s.emailEncrypted, iv: s.emailIv, tag: s.emailTag }
    const email = upgrade(stored)
    const emailHash = EncryptionService.emailHash(email?.text ?? EncryptionService.decrypt(stored))
    if (!email && emailHash === s.emailHash) return
    const { count } = await prisma.digestSubscriber.updateMany({
      where: { id: s.id, emailIv: s.emailIv },
      data: {
        emailHash, updatedAt: s.updatedAt,
        ...(email && { emailEncrypted: email.data.encrypted, emailIv: email.data.iv, emailTag: email.data.tag }),
      },
    })
    if (email) subscribers.reencrypted += count
    if (emailHash !== s.emailHash) subscribers.rehashed += count
  })

  const votes = tally()
  await walk(votes, after => prisma.vote.findMany({
    where: { id: { gt: after }, reasoningEncrypted: { not: null } }, orderBy: { id: 'asc' }, take: PAGE,
    select: { id: true, reasoningEncrypted: true, reasoningIv: true, reasoningTag: true, updatedAt: true },
  }), async v => {
    const next = upgrade({ encrypted: v.reasoningEncrypted!, iv: v.reasoningIv ?? '', tag: v.reasoningTag ?? '' })
    if (!next) return
    const { count } = await prisma.vote.updateMany({
      where: { id: v.id, reasoningIv: v.reasoningIv },
      data: {
        reasoningEncrypted: next.data.encrypted, reasoningIv: next.data.iv, reasoningTag: next.data.tag,
        updatedAt: v.updatedAt,
      },
    })
    votes.reencrypted += count
  })

  return NextResponse.json({
    success: true,
    deleted,
    users, subscribers, votes,
    complete,
    // Only a run that had nothing left to change proves the old key is unused.
    safeToRemovePreviousKey: complete
      && [users, subscribers, votes].every(t => t.reencrypted + t.rehashed + t.failed + t.conflicts === 0),
    elapsedMs: Date.now() - started,
  })
}
