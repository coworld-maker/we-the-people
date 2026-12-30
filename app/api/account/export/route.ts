import { NextResponse } from 'next/server'
import { auth, clerkClient } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { LIMITS, takeShared } from '@/lib/rate-limit'

/** A stored encrypted value as text; null if none was saved. */
function readable(encrypted: string | null, iv: string | null, tag: string | null): string | null {
  if (!encrypted || !iv || !tag) return null
  try {
    return EncryptionService.decrypt({ encrypted, iv, tag })
  } catch {
    // Say so rather than leave it out: the person is entitled to know we hold it.
    return '[stored, but could not be read — email privacy@democracyunlocked.com]'
  }
}

/**
 * GDPR Article 20 — Right to Data Portability.
 * CCPA / CPRA — Right to Know.
 *
 * Returns a JSON file containing every personal data record we hold about
 * the authenticated user. Encrypted fields (email, ZIP) are decrypted via
 * the same helpers the rest of the app uses, but the response sanitizes any
 * IV/tag bytes — the user gets readable values, not the raw cipher metadata.
 *
 * NOTE: Audit logs of the export request itself are written before the
 * response goes out, so we have a record that the user exercised this right.
 */
export async function GET() {
  const { userId: clerkId } = await auth()
  if (!clerkId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { clerkId },
    include: {
      votes:        { include: { bill: { select: { billType: true, billNumber: true, title: true } } } },
      discussions:  { include: { bill: { select: { billType: true, billNumber: true, title: true } } } },
      notifications:true,
      auditLogs:    { orderBy: { timestamp: 'desc' } },
      billFollows:  { include: { bill: { select: { billType: true, billNumber: true, title: true } } } },
      reportsFiled: true,
    },
  })
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
  if (!(await takeShared(LIMITS.exportData, user.id))) {
    return NextResponse.json({ error: 'You’ve exported your data several times today. Try again tomorrow.' }, { status: 429 })
  }

  const email = readable(user.emailEncrypted, user.emailIv, user.emailTag)
  const digest = email && !email.startsWith('[')
    ? await prisma.digestSubscriber.findFirst({ where: { emailHash: { in: EncryptionService.emailHashCandidates(email) } } })
    : null

  // Pull profile info from Clerk (email isn't stored plaintext on our side)
  let clerkProfile: any = null
  try {
    const cc = await clerkClient()
    const u = await cc.users.getUser(clerkId)
    clerkProfile = {
      emailAddresses: u.emailAddresses.map(e => ({ email: e.emailAddress, verified: e.verification?.status === 'verified' })),
      firstName: u.firstName,
      lastName: u.lastName,
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
      lastSignInAt: u.lastSignInAt ? new Date(u.lastSignInAt).toISOString() : null,
    }
  } catch {
    // Clerk fetch failure shouldn't block the rest of the export
  }

  // Record the export in the audit log
  try {
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        eventType: 'DATA_EXPORT',
        severity: 'info',
        message: 'User exercised right to data portability (GDPR Art. 20 / CCPA)',
        metadata: { exportedAt: new Date().toISOString() },
      },
    })
  } catch {}

  // Build a clean, redacted-where-appropriate JSON payload
  const payload = {
    metadata: {
      exportedAt: new Date().toISOString(),
      regulation:
        'This export fulfills your right to data portability under GDPR Art. 20 ' +
        'and your right to know under the CCPA. If you believe any data is missing ' +
        'or incorrect, contact privacy@democracyunlocked.com.',
    },
    profile: {
      id: user.id,
      clerkId: user.clerkId,
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      email,
      zipCode: readable(user.zipCodeEncrypted, user.zipCodeIv, user.zipCodeTag),
      state: user.state,
      alertPlace: user.alertPlace,
      profilePublic: user.profilePublic,
      votesPublic: user.votesPublic,
      emailNotifications: user.emailNotifications,
      emailChoiceAt: user.emailChoiceAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastLoginAt: user.lastLoginAt,
    },
    clerkProfile,
    votes: user.votes.map(v => ({
      bill: v.bill ? `${v.bill.billType} ${v.bill.billNumber} — ${v.bill.title}` : null,
      position: v.position,
      reasoning: readable(v.reasoningEncrypted, v.reasoningIv, v.reasoningTag),
      isAnonymous: v.isAnonymous,
      confidence: v.confidence,
      castAt: v.createdAt,
    })),
    discussions: user.discussions.map(d => ({
      bill: d.bill ? `${d.bill.billType} ${d.bill.billNumber} — ${d.bill.title}` : null,
      content: d.content,
      parentId: d.parentId,
      postedAt: d.createdAt,
    })),
    notifications: user.notifications.map(n => ({
      type: n.type,
      title: n.title,
      message: n.message,
      read: n.read,
      createdAt: n.createdAt,
    })),
    auditLogs: user.auditLogs.map(a => ({
      eventType: a.eventType,
      severity: a.severity,
      message: a.message,
      metadata: a.metadata,
      timestamp: a.timestamp,
    })),
    billsFollowed: user.billFollows.map(f => ({
      bill: `${f.bill.billType} ${f.bill.billNumber} — ${f.bill.title}`,
      followedAt: f.createdAt,
    })),
    reportsFiled: user.reportsFiled.map(r => ({
      commentId: r.discussionId,
      reason: r.reason,
      detail: r.detail,
      status: r.status,
      createdAt: r.createdAt,
    })),
    weeklyDigestSubscription: digest && {
      zip: digest.zip,
      state: digest.state,
      district: digest.district,
      confirmedAt: digest.confirmedAt,
      lastSentAt: digest.lastSentAt,
      createdAt: digest.createdAt,
    },
  }

  const filename = `democracy-unlocked-export-${new Date().toISOString().split('T')[0]}.json`
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
