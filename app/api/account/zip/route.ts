import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { alertPlace, readAlertPlace } from '@/lib/data/alerts'
import { currentDistrict, resolveSignupPlace } from '@/lib/data/digestSignup'
import { lookupZip } from '@/lib/data/zip-lookup'
import { LIMITS, takeShared } from '@/lib/rate-limit'
import { EncryptionService } from '@/lib/security/encryption'
import { UserService } from '@/lib/services/userService'
import { abbrToName } from '@/lib/utils/state-codes'

/**
 * The member's optional ZIP: it tells the daily alerts who their members of
 * Congress are, and removing it stops those alerts. Only ever touches the
 * signed-in person's own row.
 */

/** No senators, and a House delegate who can't vote on final passage. */
const NO_VOTE = new Set(['DC', 'PR', 'GU', 'VI', 'AS', 'MP'])

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
const none = () => NextResponse.json({ zip: null, state: null, district: null })

export async function GET() {
  const { userId: clerkId } = await auth()
  if (!clerkId) return unauthorized()
  const user = await prisma.user.findUnique({
    where: { clerkId },
    select: { alertPlace: true, zipCodeEncrypted: true, zipCodeIv: true, zipCodeTag: true },
  })
  if (!user?.alertPlace || !user.zipCodeEncrypted || !user.zipCodeIv || !user.zipCodeTag) return none()
  const { state, district } = readAlertPlace(user.alertPlace)
  try {
    const zip = EncryptionService.decrypt({ encrypted: user.zipCodeEncrypted, iv: user.zipCodeIv, tag: user.zipCodeTag })
    return NextResponse.json({ zip, state, district: currentDistrict(zip, state, district) })
  } catch {
    // It sends no alerts either, and entering it again replaces it.
    console.error('[zip] a stored ZIP could not be decrypted')
    return none()
  }
}

/**
 * POST { zip, state?, district?, senatorsOnly? }
 * A ZIP in several districts saves nothing until one is picked: the answer is
 * { saved: false, options }. senatorsOnly saves it without a House member.
 */
export async function POST(req: Request) {
  const { userId: clerkId } = await auth()
  if (!clerkId) return unauthorized()
  const user = await UserService.getCurrentUser()
  if (!user) return unauthorized()
  if (!(await takeShared(LIMITS.zip, user.id))) {
    return NextResponse.json({ error: 'Too many tries. Please wait an hour.' }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  const senatorsOnly = body?.senatorsOnly === true
  const picked = !!body?.state && !!body?.district
  const found = typeof body?.zip === 'string' ? lookupZip(body.zip.trim()) : null
  if (found?.ambiguous && !picked && !senatorsOnly) return NextResponse.json({ saved: false, options: found.matches })

  const place = resolveSignupPlace(body?.zip, body?.state, senatorsOnly ? null : body?.district)
  if ('error' in place) return NextResponse.json({ error: place.error }, { status: 400 })
  if (NO_VOTE.has(place.state)) {
    return NextResponse.json({
      error: `${abbrToName(place.state)} has no senators, and its House delegate can’t vote on final passage, so there are no votes to alert you about.`,
    }, { status: 400 })
  }

  const zip = EncryptionService.encrypt(place.zip)
  await prisma.user.update({
    where: { id: user.id },
    data: {
      alertPlace: alertPlace(place.state, place.district),
      zipCodeEncrypted: zip.encrypted, zipCodeIv: zip.iv, zipCodeTag: zip.tag,
    },
  })
  return NextResponse.json({ saved: true, ...place })
}

export async function DELETE() {
  const { userId: clerkId } = await auth()
  if (!clerkId) return unauthorized()
  await prisma.user.updateMany({
    where: { clerkId },
    data: { zipCodeEncrypted: null, zipCodeIv: null, zipCodeTag: null, alertPlace: null },
  })
  return NextResponse.json({ ok: true })
}
