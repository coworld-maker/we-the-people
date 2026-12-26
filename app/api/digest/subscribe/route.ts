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
import { LIMITS, takeShared, clientIp } from '@/lib/rate-limit'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'
const CHECK_INBOX = 'Check your inbox for a confirmation link.'

// Don't re-send a confirmation to the same address more than every 10 minutes
// (LIMITS.signupAddress also caps it per day).
const RESEND_AFTER_MS = 10 * 60_000

export async function POST(req: Request) {
  if (!(await takeShared(LIMITS.signupVisitor, clientIp(req.headers)))) {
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

  const emailHash = EncryptionService.emailHash(email)
  const existing = await prisma.digestSubscriber.findFirst({
    where: { emailHash: { in: EncryptionService.emailHashCandidates(email) } },
  })

  // Already confirmed: change nothing (an unconfirmed request must not be able
  // to move someone else's subscription) and give the same answer.
  if (existing?.confirmedAt) return NextResponse.json({ ok: true, message: CHECK_INBOX })
  if (existing && Date.now() - existing.updatedAt.getTime() < RESEND_AFTER_MS) {
    return NextResponse.json({ ok: true, message: CHECK_INBOX })
  }

  // Someone else's inbox must not be a target: a few emails per address per
  // day, with the usual answer so the limit itself reveals nothing.
  if (!(await takeShared(LIMITS.signupAddress, email))) return NextResponse.json({ ok: true, message: CHECK_INBOX })
  if (!(await takeShared(LIMITS.signupAll))) {
    return NextResponse.json({ error: 'Sign-ups are very busy right now. Try again tomorrow.' }, { status: 503 })
  }

  const confirmToken = EncryptionService.generateToken(24)
  const enc = EncryptionService.encrypt(email)
  const data = {
    emailEncrypted: enc.encrypted, emailIv: enc.iv, emailTag: enc.tag, emailHash,
    zip: place.zip, state: place.state, district: place.district, confirmToken,
  }
  let row: { id: string }
  try {
    row = existing
      ? await prisma.digestSubscriber.update({ where: { id: existing.id }, data })
      : await prisma.digestSubscriber.create({ data: { ...data, unsubToken: EncryptionService.generateToken(24) } })
  } catch (e) {
    // P2002: a double click; the other request is sending the email.
    // P2025: the row was removed in between.
    const code = (e as { code?: string })?.code
    if (code === 'P2002' || code === 'P2025') return NextResponse.json({ ok: true, message: CHECK_INBOX })
    throw e
  }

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
