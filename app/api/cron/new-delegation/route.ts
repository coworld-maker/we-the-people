/**
 * One-off "Meet your new delegation" email to confirmed digest subscribers,
 * after a new Congress is sworn in (Jan 3, 2027 for the 120th).
 *
 * Dry run by default: returns what WOULD go out and sends nothing. Sends only
 * with ?send=1, and only when the roster has turned over (members whose first
 * year in their chamber is this Congress's first year exist). Each subscriber
 * gets it once per Congress (welcomedCongress).
 *
 * Auth: Authorization: Bearer <CRON_SECRET>. Run the rep, FEC-id and committee
 * syncs first so the roster is the new one.
 */
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { EncryptionService } from '@/lib/security/encryption'
import { sendEmail, buildNewDelegationHtml } from '@/lib/email'
import { congressForDate } from '@/lib/bill-status'
import { meetDelegation, congressStartYear, fmtUsd, type MeetMember } from '@/lib/data/newDelegation'
import { abbrToName } from '@/lib/utils/state-codes'
import { currentDistrict } from '@/lib/data/digestSignup'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'
export const maxDuration = 300

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`

function statusLine(m: MeetMember): string {
  if (m.isNew) return `New to the ${m.chamber} this Congress`
  return m.sinceYear ? `In the ${m.chamber} since ${m.sinceYear}` : m.chamber
}

export async function GET(req: NextRequest) { return POST(req) }

export async function POST(req: NextRequest) {
  if (!checkSyncAuth(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const send = new URL(req.url).searchParams.get('send') === '1'

  const congress = congressForDate()
  const start = congressStartYear(congress)
  const [rosterSize, newMembers] = await Promise.all([
    prisma.representative.count({ where: { currentTerm: true } }),
    prisma.representative.count({ where: { currentTerm: true, firstYearInChamber: start } }),
  ])
  const rosterReady = rosterSize >= 530 && newMembers > 0

  const subs = await prisma.digestSubscriber.findMany({
    where: { confirmedAt: { not: null }, OR: [{ welcomedCongress: null }, { welcomedCongress: { lt: congress } }] },
    select: { id: true, emailEncrypted: true, emailIv: true, emailTag: true, state: true, district: true, unsubToken: true, zip: true },
  }).then(rows => rows.map(s => ({ ...s, district: currentDistrict(s.zip, s.state, s.district, congress) })))

  const summary = { congress, rosterSize, newMembers, rosterReady, pending: subs.length, sent: 0, failed: 0, dryRun: !send }
  if (!send) return NextResponse.json(summary)
  if (!rosterReady) {
    return NextResponse.json({ ...summary, error: 'Roster has not turned over yet; run the rep sync after Jan 3 and retry.' }, { status: 409 })
  }

  const cache = new Map<string, MeetMember[]>()
  for (const sub of subs) {
    let email: string | null = null
    try { email = EncryptionService.decrypt({ encrypted: sub.emailEncrypted, iv: sub.emailIv, tag: sub.emailTag }) } catch { /* skip */ }
    const key = `${sub.state}:${sub.district ?? ''}`
    if (!cache.has(key)) cache.set(key, await meetDelegation(sub.state, sub.district))
    const members = cache.get(key)!
    if (!email || members.length === 0) { summary.failed++; continue }

    const placeLabel = sub.district == null ? `${abbrToName(sub.state) ?? sub.state} (your senators)`
      : sub.district === '0' ? `${sub.state} at-large` : `${sub.state}-${sub.district}`
    const unsubUrl = `${BASE_URL}/api/digest/unsubscribe?token=${sub.unsubToken}`
    const pageUrl = `${BASE_URL}/meet-your-delegation?zip=${sub.zip}${sub.district != null ? `&d=${sub.state}-${sub.district}` : ''}`

    const ok = await sendEmail({
      to: email,
      subject: `Meet your ${ordinal(congress)} Congress delegation`,
      html: buildNewDelegationHtml({
        congressLabel: ordinal(congress),
        placeLabel,
        pageUrl,
        unsubUrl,
        members: members.map(m => ({
          name: `${m.chamber === 'Senate' ? 'Sen.' : 'Rep.'} ${m.fullName} (${m.party})`,
          status: statusLine(m),
          committees: m.committees,
          employers: (m.donors?.employers ?? []).map(e => ({ name: e.employer, total: fmtUsd(e.total) })),
          donorNote: m.donors ? `${Number(m.donors.cycle) - 1}–${m.donors.cycle} cycle` : null,
          url: `${BASE_URL}/scorecards/${m.bioguideId}`,
        })),
      }),
      headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    })
    if (ok) {
      summary.sent++
      await prisma.digestSubscriber.update({ where: { id: sub.id }, data: { welcomedCongress: congress } })
    } else summary.failed++
  }
  return NextResponse.json(summary)
}
