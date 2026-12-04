// Public: weekly delegation digest with ZIP + email, no account.
// Double opt-in — nothing is sent until the confirmation link is clicked, so
// nobody can sign someone else up for mail. The response never says whether
// an address is already subscribed.
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { sendEmail, buildConfirmHtml } from '@/lib/email'
import { normalizeEmail, resolveSignupPlace } from '@/lib/data/digestSignup'
import { abbrToName } from '@/lib/utils/state-codes'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'
const CHECK_INBOX = 'Check your inbox for a confirmation link.'

// Per-instance limit; enough to stop a script hammering one function instance.
const PER_HOUR = 5
const hits = new Map<string, number[]>()
function limited(key: string): boolean {
  const now = Date.now()
  const list = (hits.get(key) ?? []).filter(t => now - t < 3600_000)
  if (list.length >= PER_HOUR) { hits.set(key, list); return true }
  list.push(now); hits.set(key, list)
  return false
}

// Don't re-send a confirmation to the same address more than every 10 minutes.
const RESEND_AFTER_MS = 10 * 60_000

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (limited(ip)) {
    return NextResponse.json({ error: 'Too many signups from this connection. Try again in an hour.' }, { status: 429 })
  }

  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Bad request.' }, { status: 400 })

  // Honeypot field, hidden from people. Bots fill it; pretend it worked.
  if (typeof body.website === 'string' && body.website.trim()) {
    return NextResponse.json({ ok: true, message: CHECK_INBOX })
  }

  const email = normalizeEmail(body.email)
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  const place = resolveSignupPlace(body.zip, body.state, body.district)
  if ('error' in place) return NextResponse.json({ error: place.error }, { status: 400 })

  const emailHash = EncryptionService.hash(email)
  const existing = await prisma.digestSubscriber.findUnique({ where: { emailHash } })

  // Already confirmed: change nothing (an unconfirmed request must not be able
  // to move someone else's subscription) and give the same answer.
  if (existing?.confirmedAt) return NextResponse.json({ ok: true, message: CHECK_INBOX })
  if (existing && Date.now() - existing.updatedAt.getTime() < RESEND_AFTER_MS) {
    return NextResponse.json({ ok: true, message: CHECK_INBOX })
  }

  const confirmToken = EncryptionService.generateToken(24)
  const enc = EncryptionService.encrypt(email)
  const data = {
    emailEncrypted: enc.encrypted, emailIv: enc.iv, emailTag: enc.tag,
    zip: place.zip, state: place.state, district: place.district, confirmToken,
  }
  const row = existing
    ? await prisma.digestSubscriber.update({ where: { id: existing.id }, data })
    : await prisma.digestSubscriber.create({ data: { ...data, emailHash, unsubToken: EncryptionService.generateToken(24) } })

  const stateName = abbrToName(place.state) ?? place.state
  const placeLabel = place.district == null ? `${stateName} (your senators)`
    : place.district === '0' ? `${place.state} at-large` : `${place.state}-${place.district}`
  const ok = await sendEmail({
    to: email,
    subject: 'Confirm your weekly delegation digest',
    html: buildConfirmHtml({ confirmUrl: `${BASE_URL}/api/digest/confirm?token=${confirmToken}`, placeLabel }),
  })
  if (!ok) {
    // Never confirmed, and no email went out: drop it, so an immediate retry
    // sends instead of hitting the 10-minute resend guard above.
    await prisma.digestSubscriber.deleteMany({ where: { id: row.id, confirmedAt: null } })
    return NextResponse.json({ error: "We couldn't send the confirmation email right now. Try again later." }, { status: 503 })
  }
  return NextResponse.json({ ok: true, message: CHECK_INBOX })
}
