/**
 * Weekly digest cron — Mondays 8 AM UTC (vercel.json). One template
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
import { abbrToName } from '@/lib/utils/state-codes'
import { buildWeeklyDigestHtml, digestSubject, type WeeklyDigest } from '@/lib/digest/template'
import { loadWeekContext, followedMovedBills, toMoved, BASE_URL, type WeekContext } from '@/lib/digest/weeklyData'

export const maxDuration = 300

function decryptEmail(r: { emailEncrypted: string; emailIv: string; emailTag: string }): string | null {
  try { return EncryptionService.decrypt({ encrypted: r.emailEncrypted, iv: r.emailIv, tag: r.emailTag }) } catch { return null }
}

function placeLabel(state: string, district: string | null): string {
  if (district == null) return `${abbrToName(state) ?? state} senators`
  return district === '0' ? `${state} at-large` : `${state}-${district}`
}

function compose(ctx: WeekContext, p: {
  greeting: string | null; place: string | null; members: DelegationMember[];
  followed: WeeklyDigest['followed']; unsubUrl: string; unsubLabel: string; quickLinks: WeeklyDigest['quickLinks']
}): WeeklyDigest {
  return {
    weekOf: ctx.weekOf,
    greeting: p.greeting,
    placeLabel: p.place,
    delegationNames: p.members.map(m => m.fullName),
    votes: p.place ? ctx.votesFor(p.members) : [],
    numbers: ctx.numbers,
    becameLaw: ctx.becameLaw,
    closest: ctx.closest,
    followed: p.followed,
    question: ctx.question,
    quickLinks: p.quickLinks,
    constitution: ctx.constitution,
    unsubUrl: p.unsubUrl,
    unsubLabel: p.unsubLabel,
    siteUrl: BASE_URL,
  }
}

const memberLinks = (members: DelegationMember[]) =>
  members.map(m => ({ label: `${m.chamber === 'Senate' ? 'Sen.' : 'Rep.'} ${m.fullName.split(' ').slice(-1)[0]}'s record`, url: `${BASE_URL}/scorecards/${m.bioguideId}` }))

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
      where: { emailNotifications: true },
      select: {
        id: true, firstName: true, state: true, emailEncrypted: true, emailIv: true, emailTag: true,
        billFollows: { select: { billId: true } },
      },
    }),
    prisma.digestSubscriber.findMany({
      where: { confirmedAt: { not: null }, OR: [{ lastSentAt: null }, { lastSentAt: { lt: sixDaysAgo } }] },
      select: { id: true, emailEncrypted: true, emailIv: true, emailTag: true, state: true, district: true, unsubToken: true },
    }),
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

  const generalLinks = [
    { label: 'All bills', url: `${BASE_URL}/bills` },
    { label: 'Meet your delegation', url: `${BASE_URL}/meet-your-delegation` },
  ]

  if (preview) {
    const members = delegationOf(pState, pDistrict)
    const d = compose(ctx, {
      greeting: null, place: placeLabel(pState, pDistrict), members, followed: [],
      unsubUrl: `${BASE_URL}/digest`, unsubLabel: 'Unsubscribe', quickLinks: [...memberLinks(members), ...generalLinks],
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
      place: u.state && members.length ? placeLabel(u.state, null) : null,
      members, followed,
      unsubUrl: `${BASE_URL}/account/privacy`, unsubLabel: 'Turn off digest emails',
      quickLinks: [{ label: 'Your dashboard', url: `${BASE_URL}/dashboard` }, ...memberLinks(members), ...generalLinks],
    })
    const ok = await sendEmail({ to: email, subject: digestSubject(d), html: buildWeeklyDigestHtml(d) })
    if (ok) usersSent++; else usersSkipped++
  }

  // ── ZIP-only subscribers ─────────────────────────────────────────────────
  let subsSent = 0, subsSkipped = 0
  for (const s of subs) {
    const email = decryptEmail(s)
    const members = delegationOf(s.state, s.district)
    if (!email || members.length === 0) { subsSkipped++; continue }
    const unsubUrl = `${BASE_URL}/api/digest/unsubscribe?token=${s.unsubToken}`
    const d = compose(ctx, {
      greeting: null, place: placeLabel(s.state, s.district), members, followed: [],
      unsubUrl, unsubLabel: 'Unsubscribe',
      quickLinks: [...memberLinks(members), ...generalLinks],
    })
    const ok = await sendEmail({
      to: email, subject: digestSubject(d), html: buildWeeklyDigestHtml(d),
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
