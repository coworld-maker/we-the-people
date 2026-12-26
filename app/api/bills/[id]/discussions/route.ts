import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { UserService } from '@/lib/services/userService'
import { isModerator } from '@/lib/admin'
import { publicThread } from '@/lib/data/discussionAuthor'
import { moderateContent } from '@/lib/moderation'
import { LIMITS, takeShared } from '@/lib/rate-limit'

// Newest threads shown, and replies under each comment. Public and uncached,
// so one very long thread must not make every view expensive.
const MAX_THREADS = 200
const MAX_REPLIES = 100

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // Public read — authors go out as usernames only (publicThread); posting
  // and deleting below keep their own auth checks.
  const { userId } = await auth()
  const { id: billId } = await params

  const discussions = await prisma.discussion.findMany({
    where: { billId, parentId: null },
    include: {
      user: { select: { username: true } },
      replies: {
        include: {
          user: { select: { username: true } },
          replies: {
            include: {
              user: { select: { username: true } },
            },
            orderBy: { createdAt: 'asc' },
            take: MAX_REPLIES,
          },
        },
        orderBy: { createdAt: 'asc' },
        take: MAX_REPLIES,
      },
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_THREADS,
  })

  // Moderator = env admin OR DB isModerator flag (only possible when signed in)
  const me = userId ? await UserService.getCurrentUser() : null
  const isAdmin = userId ? isModerator(userId, me as any) : false

  return NextResponse.json({ discussions: discussions.map(d => publicThread(d)), isAdmin })
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId: clerkUserId } = await auth()
  if (!clerkUserId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
  if (user.isBanned) {
    return NextResponse.json({ error: 'Your account is suspended from posting.' }, { status: 403 })
  }
  // Comments are anonymous: the author is shown only by the username they
  // chose. The page asks for one first; this enforces it for direct calls.
  if (!user.username) {
    return NextResponse.json({ error: 'Choose a username before posting.' }, { status: 403 })
  }

  const { id: billId } = await params
  const body = await request.json().catch(() => null)
  const content = body?.content
  const parentId = body?.parentId ?? null

  if (!content || typeof content !== 'string') {
    return NextResponse.json({ error: 'Content is required' }, { status: 400 })
  }
  if (parentId !== null && typeof parentId !== 'string') {
    return NextResponse.json({ error: 'Invalid reply' }, { status: 400 })
  }

  const verdict = moderateContent(content)
  if (!verdict.allowed) {
    return NextResponse.json({ error: verdict.reason }, { status: 400 })
  }

  // Verify bill exists
  const bill = await prisma.bill.findUnique({ where: { id: billId }, select: { id: true } })
  if (!bill) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })

  // If reply, verify the parent is on this bill and limit depth
  if (parentId) {
    const parent = await prisma.discussion.findUnique({
      where: { id: parentId },
      include: { parent: true },
    })
    if (!parent || parent.billId !== billId) {
      return NextResponse.json({ error: 'Parent comment not found' }, { status: 404 })
    }
    // Allow max 2 levels of nesting
    if (parent.parent?.parentId) {
      return NextResponse.json({ error: 'Maximum reply depth reached' }, { status: 400 })
    }
  }

  if (!(await takeShared(LIMITS.comment, user.id)) || !(await takeShared(LIMITS.commentDay, user.id))) {
    return NextResponse.json({ error: 'You’re posting very quickly. Please wait a while and try again.' }, { status: 429 })
  }

  const discussion = await prisma.discussion.create({
    data: {
      content: content.trim(),
      billId,
      userId: user.id,
      parentId,
    },
    include: {
      user: { select: { username: true } },
    },
  })

  return NextResponse.json({ discussion: publicThread(discussion) })
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId: clerkUserId } = await auth()
  if (!clerkUserId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Only moderators (env admins or DB isModerator) can delete
  const me = await UserService.getCurrentUser()
  if (!isModerator(clerkUserId, me as any)) {
    return NextResponse.json({ error: 'Moderator access required' }, { status: 403 })
  }

  const { id: billId } = await params
  const commentId = new URL(request.url).searchParams.get('commentId')

  if (!commentId) {
    return NextResponse.json({ error: 'commentId is required' }, { status: 400 })
  }

  const deleted = await prisma.$transaction(async tx => {
    const comment = await tx.discussion.findFirst({ where: { id: commentId, billId }, select: { id: true } })
    if (!comment) return false

    // Every level under the comment. Deleting only direct replies left replies
    // to those behind, and they reappeared as comments of their own.
    const levels: string[][] = [[comment.id]]
    for (;;) {
      const next = await tx.discussion.findMany({
        where: { parentId: { in: levels[levels.length - 1] } },
        select: { id: true },
      })
      if (next.length === 0) break
      levels.push(next.map(d => d.id))
    }

    await tx.contentReport.updateMany({
      where: { discussionId: { in: levels.flat() }, status: 'open' },
      data: { status: 'actioned', reviewedAt: new Date() },
    })
    for (const ids of levels.reverse()) await tx.discussion.deleteMany({ where: { id: { in: ids } } })
    return true
  })
  if (!deleted) return NextResponse.json({ error: 'Comment not found' }, { status: 404 })

  return NextResponse.json({ deleted: true })
}
