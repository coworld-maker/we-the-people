/**
 * Weekly digest — Mondays 12:00 UTC = 7 AM Eastern, sent by the GitHub workflow
 * .github/workflows/weekly-digest.yml (moved off the Vercel cron so runs are
 * visible and re-runnable; on 2026-12-07 that cron ran but Resend's rate limit
 * stopped it after 10 of 24 — sendEmail now paces and retries). Re-runs skip
 * anyone sent in the last 6 days. It used
 * to run at 08:00 UTC, i.e. 3 AM Eastern, and sank under the morning's mail. One template
 * (lib/digest/template.ts) for both audiences:
 *   - account holders with emailNotifications: their state's senators' votes,
 *     bills they follow that moved, plus the shared sections;
 *   - confirmed ZIP-only subscribers (DigestSubscriber): their senators' and
 *     House member's votes, plus the shared sections.
 *
 * Auth: Vercel cron header OR Authorization: Bearer <CRON_SECRET>.
 * ?preview=1 (same auth) renders a sample for a delegation instead of sending:
 *   &state=GA&district=3
 */
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { sendEmail } from '@/lib/email'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { rostersFor, delegationFrom, type DelegationMember } from '@/lib/data/delegation'
import { currentDistrict } from '@/lib/data/digestSignup'
import { abbrToName } from '@/lib/utils/state-codes'
import { buildWeeklyDigestHtml, buildWeeklyDigestText, digestSubject, type WeeklyDigest } from '@/lib/digest/template'
import { ordinal } from '@/lib/digest/plainLanguage'
import { loadWeekContext, followedMovedBills, toMoved, BASE_URL, type WeekContext } from '@/lib/digest/weeklyData'

export const maxDuration = 300

function decryptEmail(r: { emailEncrypted: string; emailIv: string; emailTag: string }): string | null {
  try { return EncryptionService.decrypt({ encrypted: r.emailEncrypted, iv: r.emailIv, tag: r.emailTag }) } catch { return null }
}

function placeLabel(state: string, district: string | null): string {
  if (district == null) return `${abbrToName(state) ?? state} senators`
  return district === '0' ? `${state} at-large` : `${state}-${district}`
}

/** "Georgia's 3rd District" / "Georgia" (senators only) / "Wyoming" (at-large). */
function placeName(state: string, district: string | null): string {
  const name = abbrToName(state) ?? state
  return district == null || district === '0' ? name : `${name}'s ${ordinal(Number(district))} District`
}

function compose(ctx: WeekContext, p: {
  greeting: string | null; state: string | null; district: string | null; members: DelegationMember[];
  followed: WeeklyDigest['followed']; unsubUrl: string; unsubLabel: string; links: WeeklyDigest['links']
}): WeeklyDigest {
  const place = p.state && p.members.length ? placeLabel(p.state, p.district) : null
  return {
    weekOf: ctx.weekOf,
    greeting: p.greeting,
    placeLabel: place,
    placeName: p.state && place ? placeName(p.state, p.district) : null,
    members: place && p.state ? ctx.membersFor(p.members, p.state, p.district) : [],
    numbers: ctx.numbers,
    closest: ctx.closest,
    followed: p.followed,
    question: ctx.question,
    links: p.links,
    signupUrl: `${BASE_URL}/digest`,
    unsubUrl: p.unsubUrl,
    unsubLabel: p.unsubLabel,
  }
}

const generalLinks = [
  { label: 'Your members\' full records', url: `${BASE_URL}/meet-your-delegation` },
  { label: 'All bills', url: `${BASE_URL}/bills` },
]

export async function GET(req: NextRequest) {
  if (!checkSyncAuth(req, { allowVercelCron: true })) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const params = new URL(req.url).searchParams

  // ── Who gets it ───────────────────────────────────────────────────────────
  const sixDaysAgo = new Date(Date.now() - 6 * 24 * 3600_000)
  const preview = params.get('preview') === '1'

  const [users, subs] = preview ? [[], []] as const : await Promise.all([
    prisma.user.findMany({
      // Skip anyone already sent this week, so a re-run can't double-send.
      where: { emailNotifications: true, OR: [{ digestSentAt: null }, { digestSentAt: { lt: sixDaysAgo } }] },
      select: {
        id: true, firstName: true, state: true, emailEncrypted: true, emailIv: true, emailTag: true,
        billFollows: { select: { billId: true } },
      },
    }),
    prisma.digestSubscriber.findMany({
      where: { confirmedAt: { not: null }, OR: [{ lastSentAt: null }, { lastSentAt: { lt: sixDaysAgo } }] },
      select: { id: true, emailEncrypted: true, emailIv: true, emailTag: true, state: true, district: true, unsubToken: true, zip: true },
    }).then(rows => rows.map(s => ({ ...s, district: currentDistrict(s.zip, s.state, s.district) }))),
  ])

  const pState = (params.get('state') ?? 'GA').toUpperCase()
  const pDistrict = params.get('district')
  const states = preview ? [pState] : [...users.map(u => u.state).filter((s): s is string => !!s), ...subs.map(s => s.state)]
  const rosters = await rostersFor(states)
  const delegationOf = (state: string | null, district: string | null) =>
    state ? delegationFrom(rosters.get(state) ?? [], district) : []

  const allMembers = preview
    ? delegationOf(pState, pDistrict)
    : [...users.flatMap(u => delegationOf(u.state, null)), ...subs.flatMap(s => delegationOf(s.state, s.district))]
  const ctx = await loadWeekContext(Array.from(new Set(allMembers.map(m => m.bioguideId))))

  if (preview) {
    const members = delegationOf(pState, pDistrict)
    const d = compose(ctx, {
      greeting: null, state: pState, district: pDistrict, members, followed: [],
      unsubUrl: `${BASE_URL}/digest`, unsubLabel: 'Unsubscribe', links: generalLinks,
    })
    return new NextResponse(buildWeeklyDigestHtml(d), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Subject': digestSubject(d) } })
  }

  // ── Account holders ──────────────────────────────────────────────────────
  const followedIds = Array.from(new Set(users.flatMap(u => u.billFollows.map(f => f.billId))))
  const followedBills = await followedMovedBills(followedIds)
  let usersSent = 0, usersSkipped = 0
  for (const u of users) {
    const email = decryptEmail(u)
    if (!email) { usersSkipped++; continue }
    const members = delegationOf(u.state, null)
    const followed = u.billFollows
      .map(f => followedBills.get(f.billId))
      .filter((b): b is NonNullable<typeof b> => !!b && !!b.latestActionDate && b.latestActionDate >= ctx.since)
      .slice(0, 5).map(b => toMoved(b))
    const d = compose(ctx, {
      greeting: u.firstName || null,
      state: u.state, district: null, members, followed,
      unsubUrl: `${BASE_URL}/account/privacy`, unsubLabel: 'Turn off digest emails',
      links: [{ label: 'Your dashboard', url: `${BASE_URL}/dashboard` }, ...generalLinks],
    })
    const ok = await sendEmail({ to: email, subject: digestSubject(d), html: buildWeeklyDigestHtml(d), text: buildWeeklyDigestText(d) })
    if (ok) {
      usersSent++
      await prisma.user.update({ where: { id: u.id }, data: { digestSentAt: new Date() } })
    } else usersSkipped++
  }

  // ── ZIP-only subscribers ─────────────────────────────────────────────────
  let subsSent = 0, subsSkipped = 0
  for (const s of subs) {
    const email = decryptEmail(s)
    const members = delegationOf(s.state, s.district)
    if (!email || members.length === 0) { subsSkipped++; continue }
    const unsubUrl = `${BASE_URL}/api/digest/unsubscribe?token=${s.unsubToken}`
    const d = compose(ctx, {
      greeting: null, state: s.state, district: s.district, members, followed: [],
      unsubUrl, unsubLabel: 'Unsubscribe', links: generalLinks,
    })
    const ok = await sendEmail({
      to: email, subject: digestSubject(d), html: buildWeeklyDigestHtml(d), text: buildWeeklyDigestText(d),
      headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    })
    if (ok) {
      subsSent++
      await prisma.digestSubscriber.update({ where: { id: s.id }, data: { lastSentAt: new Date() } })
    } else subsSkipped++
  }

  return NextResponse.json({
    ok: true,
    users: { sent: usersSent, skipped: usersSkipped, total: users.length },
    subscribers: { sent: subsSent, skipped: subsSkipped, total: subs.length },
    numbers: ctx.numbers,
  })
}
