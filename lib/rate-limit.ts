/**
 * Usage limits.
 *
 * RateLimiter counts in memory, so each server instance has its own tally:
 * free, but a visitor spread over several instances gets several allowances.
 * Fine for cheap things (analytics events).
 *
 * takeShared() counts in the database, so a limit is one limit everywhere. It
 * guards whatever costs money or reaches other people: AI calls, outgoing
 * email, comments. Each call is one small write, so don't use it on page views.
 */
import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'

export class RateLimiter {
  private hits = new Map<string, number[]>()

  constructor(private max: number, private windowMs: number) {}

  /** Records a use for `key` and returns true, or returns false if `key` is at its limit. */
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(t => now - t < this.windowMs)
    if (recent.length >= this.max) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    // Keep the map from growing without bound on a long-lived instance.
    if (this.hits.size > 5000) {
      for (const [k, ts] of this.hits) if (ts.every(t => now - t >= this.windowMs)) this.hits.delete(k)
    }
    return true
  }
}

export interface SharedLimit {
  /** What is being limited, e.g. 'ai-summary'. Stored as is. */
  name: string
  /** Uses allowed per window. */
  max: number
  windowMs: number
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Every shared limit in one place, so the worst-case spend can be read off. */
export const LIMITS = {
  // AI calls a person can start. The *All limits cap the bill whatever happens.
  aiSummaryUser: { name: 'ai-summary', max: 15, windowMs: HOUR },
  aiMapUser: { name: 'ai-map', max: 15, windowMs: HOUR },
  aiMapVisitor: { name: 'ai-map-ip', max: 3, windowMs: HOUR },
  aiMapAllVisitors: { name: 'ai-map-visitors', max: 30, windowMs: HOUR },
  aiExplainUser: { name: 'ai-explain', max: 20, windowMs: HOUR },
  aiExplainVisitor: { name: 'ai-explain-ip', max: 10, windowMs: HOUR },
  aiExplainAllVisitors: { name: 'ai-explain-visitors', max: 60, windowMs: HOUR },
  aiStateDigest: { name: 'ai-digest', max: 120, windowMs: DAY }, // 51 states, one a day each
  aiAll: { name: 'ai-all', max: 400, windowMs: DAY },
  // Confirmation emails.
  signupVisitor: { name: 'signup-ip', max: 5, windowMs: HOUR },
  signupAddress: { name: 'signup-address', max: 3, windowMs: DAY },
  signupAll: { name: 'signup-all', max: 300, windowMs: DAY },
  // Things members post.
  comment: { name: 'comment', max: 10, windowMs: 10 * 60_000 },
  commentDay: { name: 'comment-day', max: 60, windowMs: DAY },
  report: { name: 'report', max: 20, windowMs: HOUR },
  username: { name: 'username', max: 5, windowMs: DAY },
  zip: { name: 'zip', max: 20, windowMs: HOUR },
  exportData: { name: 'export', max: 5, windowMs: DAY },
  // Fetches from Congress.gov for bill text we don't hold yet.
  billTextVisitor: { name: 'bill-text-ip', max: 30, windowMs: HOUR },
  billTextAll: { name: 'bill-text-all', max: 600, windowMs: HOUR },
} satisfies Record<string, SharedLimit>

const fallback = new Map<string, RateLimiter>()

/**
 * Records a use and returns true, or false when `who` is over the limit.
 * `who` is hashed before it is stored, so no IP, email or account id is kept.
 *
 * If the table isn't there yet or the database is unreachable, falls back to
 * the per-instance count: weaker, but never unlimited and never an outage.
 */
export async function takeShared(limit: SharedLimit, who = 'all'): Promise<boolean> {
  try {
    const key = `${limit.name}:${who === 'all' ? 'all' : EncryptionService.bucketHash(who)}`
    // One atomic statement, so simultaneous requests can't both take the last use.
    // Stops counting at max + 1: refused calls don't extend anything.
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimit" ("key", "count", "resetAt")
      VALUES (${key}, 1, NOW() + ${limit.windowMs}::double precision * INTERVAL '1 millisecond')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimit"."resetAt" <= NOW() THEN 1
                       ELSE LEAST("RateLimit"."count" + 1, ${limit.max + 1}::int) END,
        "resetAt" = CASE WHEN "RateLimit"."resetAt" <= NOW()
                         THEN NOW() + ${limit.windowMs}::double precision * INTERVAL '1 millisecond'
                         ELSE "RateLimit"."resetAt" END
      RETURNING "count"`
    return Number(rows[0].count) <= limit.max
  } catch (e) {
    console.warn(`[rate-limit] shared count unavailable for ${limit.name}, using this instance's:`, (e as Error)?.message?.slice(0, 200))
    let local = fallback.get(limit.name)
    if (!local) fallback.set(limit.name, local = new RateLimiter(limit.max, limit.windowMs))
    return local.take(who)
  }
}

/** The visitor's IP as Vercel reports it, for per-visitor limits. */
export function clientIp(headers: Headers): string {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown'
}
