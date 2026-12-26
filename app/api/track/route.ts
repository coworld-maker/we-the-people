/**
 * POST /api/track — anonymous product instrumentation.
 *
 * Public route (bill pages are public, and signed-out share-link visitors
 * are exactly who dead-end detection needs to see). Stores no user IDs and
 * no IP addresses; sessionId arrives only when the client has functional
 * cookie consent (see lib/track.ts).
 */

import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { RateLimiter, clientIp } from '@/lib/rate-limit'

// Far above what a person clicks; stops a script filling the table.
const perVisitor = new RateLimiter(120, 60_000)

// Whitelist so the endpoint can't be used to stuff arbitrary garbage
const ALLOWED_EVENTS = new Set([
  'nav_click',
  'search_open',
  'search_select',
  'search_abandon',
  'guide_view',
  'guide_click',
  'page_view',
  'social_share',
])

/** Trim and cap a client-supplied string; anything else becomes null. */
function text(v: unknown, max = 80): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
}

// The only details the site sends (every track() call). Add new ones here.
const META_KEYS = ['page', 'from', 'query', 'source', 'label', 'href', 'surface', 'group', 'platform', 'context']

/** Known keys with short text values; undefined when there are none. */
function cleanMeta(meta: unknown): Record<string, string> | undefined {
  if (!meta || typeof meta !== 'object') return undefined
  const out: Record<string, string> = {}
  for (const k of META_KEYS) {
    const v = text((meta as Record<string, unknown>)[k], 200)
    if (v) out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

export async function POST(req: Request) {
  if (!perVisitor.take(clientIp(req.headers))) return NextResponse.json({ ok: false }, { status: 429 })
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body.event !== 'string' || !ALLOWED_EVENTS.has(body.event)) {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    await (prisma as any).analyticsEvent.create({
      data: {
        event: body.event,
        path: typeof body.path === 'string' ? body.path.slice(0, 200) : null,
        device: body.device === 'mobile' || body.device === 'desktop' ? body.device : null,
        sessionId: typeof body.sessionId === 'string' ? body.sessionId.slice(0, 40) : null,
        meta: cleanMeta(body.meta),
        // Where the visit came from (lib/data/attribution.ts). Capped again
        // here: the client is not to be trusted about length.
        utmSource: text(body.utmSource),
        utmMedium: text(body.utmMedium),
        utmCampaign: text(body.utmCampaign),
        utmContent: text(body.utmContent),
        utmTerm: text(body.utmTerm),
        referrerHost: text(body.referrerHost),
      },
    })

    return NextResponse.json({ ok: true })
  } catch (e) {
    // Analytics must never break anything — swallow and report ok
    console.error('[track] write failed:', e)
    return NextResponse.json({ ok: true })
  }
}
