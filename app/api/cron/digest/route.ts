/**
 * Weekly digest cron — runs every Monday at 8 AM UTC (configured in vercel.json).
 *
 * For each user with emailNotifications = true:
 *   1. Fetch bills they're following that had activity in the past 7 days.
 *   2. Fetch up to 3 trending bills (not followed, also active this week).
 *   3. Skip the send if there's nothing interesting to say.
 *   4. Send via Resend (no npm package — plain fetch to the REST API).
 *
 * Auth: Vercel cron header OR Authorization: Bearer <CRON_SECRET>
 *
 * To trigger manually:
 *   curl -H "Authorization: Bearer <CRON_SECRET>" https://www.democracyunlocked.com/api/cron/digest
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { sendEmail, buildDigestHtml, buildDelegationDigestHtml, type DelegationVoteLine } from '@/lib/email'
import { rostersFor, delegationFrom } from '@/lib/data/delegation'
import { ON_THE_BILL } from '@/lib/data/voteKinds'
import { pickLatestVotes, voteSentence, type VoteRow } from '@/lib/data/repVotes'
import { billPath } from '@/lib/data/billSlug'
import { abbrToName } from '@/lib/utils/state-codes'
import { checkSyncAuth } from '@/lib/auth/syncAuth'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.democracyunlocked.com'

function decryptEmail(user: { emailEncrypted: string; emailIv: string; emailTag: string }): string | null {
  try {
    return EncryptionService.decrypt({
      encrypted: user.emailEncrypted,
      iv: user.emailIv,
      tag: user.emailTag,
    })
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  if (!checkSyncAuth(req, { allowVercelCron: true })) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  // Active bills this week (for trending section)
  const trendingBills = await prisma.bill.findMany({
    where: { latestActionDate: { gte: sevenDaysAgo } },
    orderBy: { latestActionDate: 'desc' },
    take: 5,
    select: {
      id: true, title: true, shortTitle: true, status: true,
      latestActionText: true, latestActionDate: true,
    },
  })

  // Users with email digests enabled
  const users = await prisma.user.findMany({
    where: { emailNotifications: true },
    select: {
      id: true,
      firstName: true,
      emailEncrypted: true,
      emailIv: true,
      emailTag: true,
      billFollows: {
        select: {
          bill: {
            select: {
              id: true, title: true, shortTitle: true, status: true,
              latestActionText: true, latestActionDate: true,
            },
          },
        },
        where: {
          bill: { latestActionDate: { gte: sevenDaysAgo } },
        },
      },
    },
  })

  // Build per-user send tasks, skipping anyone with no email or nothing to say
  async function sendToUser(user: (typeof users)[number]): Promise<'sent' | 'skipped'> {
    const email = decryptEmail(user)
    if (!email) return 'skipped'

    const followedBills = user.billFollows
      .map(f => f.bill)
      .filter(Boolean)
      .map(b => ({ ...b!, url: `${BASE_URL}/bills/${b!.id}` }))

    const followedIds = new Set(followedBills.map(b => b.id))
    const trending = trendingBills
      .filter(b => !followedIds.has(b.id))
      .slice(0, 3)
      .map(b => ({ ...b, url: `${BASE_URL}/bills/${b.id}` }))

    if (followedBills.length === 0 && trending.length === 0) return 'skipped'

    const html = buildDigestHtml({
      firstName: user.firstName || '',
      followedBills,
      trendingBills: trending,
      unsubUrl: `${BASE_URL}/account/privacy`,
    })

    const ok = await sendEmail({
      to: email,
      subject: followedBills.length > 0
        ? `${followedBills.length} bill${followedBills.length > 1 ? 's' : ''} you're following moved this week`
        : 'What moved in Congress this week',
      html,
    })

    return ok ? 'sent' : 'skipped'
  }

  // Send in batches of 10 to stay well under Vercel's timeout
  const BATCH = 10
  let sent = 0
  let skipped = 0

  for (let i = 0; i < users.length; i += BATCH) {
    const batch = users.slice(i, i + BATCH)
    const results = await Promise.allSettled(batch.map(sendToUser))
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value === 'sent') sent++
      else skipped++
    }
  }

  const subscribers = await sendSubscriberDigests(sevenDaysAgo, trendingBills)

  return NextResponse.json({
    ok: true,
    sent,
    skipped,
    subscribers,
    trendingCount: trendingBills.length,
    userCount: users.length,
  })
}

// ── Account-free subscribers (ZIP + email, /digest) ─────────────────────────
// One email per confirmed subscriber: every passage vote their delegation cast
// in the past 7 days, plus what else moved. Votes only, no commentary.

const fmtDay = (d: Date | null) => d
  ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null

async function sendSubscriberDigests(
  since: Date,
  trendingBills: Array<{ id: string; title: string; shortTitle: string | null; status: string; latestActionText: string | null; latestActionDate: Date | null }>,
): Promise<{ sent: number; skipped: number; total: number }> {
  // A re-run in the same week (manual trigger) doesn't double-send.
  const sixDaysAgo = new Date(Date.now() - 6 * 24 * 3600_000)
  const subs = await prisma.digestSubscriber.findMany({
    where: { confirmedAt: { not: null }, OR: [{ lastSentAt: null }, { lastSentAt: { lt: sixDaysAgo } }] },
    select: { id: true, emailEncrypted: true, emailIv: true, emailTag: true, state: true, district: true, unsubToken: true },
  })
  if (subs.length === 0) return { sent: 0, skipped: 0, total: 0 }

  const rosters = await rostersFor(subs.map(s => s.state))
  const delegations = new Map(subs.map(s => [s.id, delegationFrom(rosters.get(s.state) ?? [], s.district)]))
  const memberIds = Array.from(new Set(Array.from(delegations.values()).flat().map(m => m.bioguideId)))

  const rows = memberIds.length === 0 ? [] : await prisma.congressVote.findMany({
    where: { bioguideId: { in: memberIds }, votedAt: { gte: since }, ...ON_THE_BILL },
    orderBy: { votedAt: 'desc' },
    select: {
      bioguideId: true, billId: true, position: true, votedAt: true, chamber: true,
      rollNumber: true, congress: true, session: true, question: true,
      bill: { select: { billType: true, billNumber: true, title: true, shortTitle: true, congress: true } },
    },
  })
  const billKeys = new Map(rows.filter(r => r.bill).map(r => [r.billId, r.bill!]))
  const votesByMember = pickLatestVotes(memberIds, rows as VoteRow[], 8)

  const moving = trendingBills.slice(0, 3).map(b => ({ ...b, url: `${BASE_URL}/bills/${b.id}` }))

  let sent = 0, skipped = 0
  for (const sub of subs) {
    const email = decryptEmail(sub)
    const members = delegations.get(sub.id) ?? []
    if (!email || members.length === 0) { skipped++; continue }

    const lines: (DelegationVoteLine & { at: string })[] = []
    for (const m of members) {
      const title = m.chamber === 'Senate' ? 'Sen.' : 'Rep.'
      for (const v of votesByMember[m.bioguideId] ?? []) {
        const key = billKeys.get(v.billId)
        lines.push({
          member: `${title} ${m.fullName} (${m.party})`,
          sentence: voteSentence(v.position, v.question),
          code: v.code, title: v.title,
          url: key ? `${BASE_URL}${billPath(key)}` : `${BASE_URL}/bills/${v.billId}`,
          date: v.votedAt ? fmtDay(new Date(v.votedAt)) : null,
          sourceUrl: v.sourceUrl,
          at: v.votedAt ?? '',
        })
      }
    }
    lines.sort((a, b) => b.at.localeCompare(a.at))

    const stateName = abbrToName(sub.state) ?? sub.state
    const placeLabel = sub.district == null ? `${stateName} senators`
      : sub.district === '0' ? `${sub.state} at-large` : `${sub.state}-${sub.district}`
    const unsubUrl = `${BASE_URL}/api/digest/unsubscribe?token=${sub.unsubToken}`

    const ok = await sendEmail({
      to: email,
      subject: lines.length > 0
        ? `Your delegation cast ${lines.length} vote${lines.length === 1 ? '' : 's'} on bills this week`
        : 'Your delegation this week',
      html: buildDelegationDigestHtml({
        placeLabel,
        members: members.map(m => m.fullName),
        votes: lines,
        moving,
        manageUrl: unsubUrl,
        lookupUrl: `${BASE_URL}/my-representatives`,
      }),
      headers: {
        'List-Unsubscribe': `<${unsubUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })
    if (ok) {
      sent++
      await prisma.digestSubscriber.update({ where: { id: sub.id }, data: { lastSentAt: new Date() } })
    } else skipped++
  }
  return { sent, skipped, total: subs.length }
}
