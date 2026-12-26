import { createHash, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'

/** Constant-time comparison: how long it takes says nothing about the secret. */
function sameSecret(given: string, secret: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(given), digest(secret))
}

/**
 * Shared auth gate for cron/sync routes.
 *
 * Returns false when CRON_SECRET is unset, so a missing env var can never
 * produce an "undefined === undefined" / "Bearer undefined" bypass that
 * would leave a sync endpoint publicly callable.
 *
 * Accepts `Authorization: Bearer <CRON_SECRET>` (GitHub Actions) or
 * `x-sync-secret: <CRON_SECRET>` (the sync-admin page). There is deliberately
 * no option to trust an `x-vercel-cron` header: a header anyone can type is not
 * proof of anything, and nothing here runs as a Vercel cron any more.
 */
export function checkSyncAuth(req: NextRequest | Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false

  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ') && sameSecret(authHeader.slice(7), secret)) return true

  const secretHeader = req.headers.get('x-sync-secret')
  return !!secretHeader && sameSecret(secretHeader, secret)
}
