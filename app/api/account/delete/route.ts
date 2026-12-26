import { NextResponse } from 'next/server'
import { auth, clerkClient } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { BillService } from '@/lib/services/billService'

/**
 * GDPR Article 17 — Right to Erasure.
 * CCPA / CPRA — Right to Delete.
 *
 * Permanently deletes everything tied to the signed-in person: votes,
 * comments (and reports about them), follows, notifications, reports they
 * filed, audit logs, a weekly-digest subscription under the same email, the
 * User row, and the Clerk sign-in.
 *
 * Their votes also leave the bill totals. Other people's replies to their
 * comments stay, as comments of their own.
 *
 * Safe to repeat: if the sign-in couldn't be removed the first time, pressing
 * the button again finishes the job.
 */
export async function POST() {
  const { userId: clerkId } = await auth()
  if (!clerkId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { clerkId },
    select: {
      id: true, emailEncrypted: true, emailIv: true, emailTag: true,
      votes: { select: { billId: true } },
    },
  })

  if (user) {
    let emailHashes: string[] = []
    try {
      emailHashes = EncryptionService.emailHashCandidates(
        EncryptionService.decrypt({ encrypted: user.emailEncrypted, iv: user.emailIv, tag: user.emailTag }),
      )
    } catch (e) {
      console.error('Account deletion: stored email unreadable, digest subscription not checked:', e)
    }

    // One transaction: a failure partway undoes all of it, so it can be retried.
    // Children go first, and explicitly, rather than trusting cascades.
    try {
      await prisma.$transaction(async tx => {
        const comments = (await tx.discussion.findMany({ where: { userId: user.id }, select: { id: true } })).map(d => d.id)
        await tx.discussion.updateMany({ where: { parentId: { in: comments } }, data: { parentId: null } })
        await tx.contentReport.deleteMany({ where: { OR: [{ discussionId: { in: comments } }, { reporterId: user.id }] } })
        await tx.discussion.deleteMany({ where: { userId: user.id } })
        await tx.vote.deleteMany({ where: { userId: user.id } })
        await tx.billFollow.deleteMany({ where: { userId: user.id } })
        await tx.notification.deleteMany({ where: { userId: user.id } })
        await tx.auditLog.deleteMany({ where: { userId: user.id } })
        await tx.digestSubscriber.deleteMany({ where: { emailHash: { in: emailHashes } } })
        await tx.user.delete({ where: { id: user.id } })
      }, { timeout: 20_000 })
    } catch (e) {
      console.error('Account deletion failed (DB):', e)
      return NextResponse.json(
        { error: 'Deletion failed — please email privacy@democracyunlocked.com and we will complete it manually within 30 days.' },
        { status: 500 },
      )
    }

    // The rest can't undo the deletion, so a failure is logged, not returned.
    // Live chat was removed in June 2026, but its old table may hold messages.
    await prisma.chatMessage.deleteMany({ where: { userId: user.id } })
      .catch(e => console.error('Account deletion: old chat messages not cleared:', e))
    for (const { billId } of user.votes) {
      await BillService.updateVoteAggregate(billId)
        .catch(e => console.error(`Account deletion: totals for ${billId} not updated:`, e))
    }
  }

  try {
    const cc = await clerkClient()
    await cc.users.deleteUser(clerkId)
  } catch (e) {
    // 404: already removed by an earlier try.
    if ((e as { status?: number })?.status !== 404) {
      console.error('Account deletion: sign-in not removed (data already deleted):', e)
      return NextResponse.json(
        { error: 'Your data is deleted, but we couldn’t remove your sign-in. Please press delete again in a minute.' },
        { status: 502 },
      )
    }
  }

  return NextResponse.json({ ok: true })
}
