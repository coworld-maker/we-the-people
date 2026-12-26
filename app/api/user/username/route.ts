/**
 * GET  /api/user/username — current user's username (or null)
 * POST /api/user/username — set/change username { username }
 *
 * Enforces validation + case-insensitive uniqueness. Username is the public
 * pseudonym shown in discussions, so people can post political opinions
 * without exposing their real name.
 */

import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { UserService } from '@/lib/services/userService'
import { validateUsername } from '@/lib/username'
import { isOffensiveName } from '@/lib/moderation'
import { LIMITS, takeShared } from '@/lib/rate-limit'

export async function GET() {
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ username: (user as any).username ?? null })
}

export async function POST(req: Request) {
  const user = await UserService.getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const result = validateUsername(typeof body?.username === 'string' ? body.username : '')
  if (!result.ok || !result.value) return NextResponse.json({ error: result.reason }, { status: 400 })
  const username = result.value
  if (isOffensiveName(username)) {
    return NextResponse.json({ error: 'That username isn’t allowed. Please choose another.' }, { status: 400 })
  }
  if (!(await takeShared(LIMITS.username, user.id))) {
    return NextResponse.json({ error: 'You’ve changed your username several times today. Try again tomorrow.' }, { status: 429 })
  }

  const taken = await prisma.$transaction(async tx => {
    // Case-insensitive uniqueness — block "JohnQ" if "johnq" exists. The lock
    // makes two people claiming the same name at once take turns.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`username:${username.toLowerCase()}`}))`
    // Not `mode: 'insensitive'`: that is a LIKE pattern, where the "_" allowed
    // in usernames matches any character ("a_b" clashed with "axb").
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "User" WHERE lower("username") = ${username.toLowerCase()} AND "id" <> ${user.id} LIMIT 1`
    if (rows.length > 0) return true
    await tx.user.update({ where: { id: user.id }, data: { username } })
    return false
  })
  if (taken) return NextResponse.json({ error: 'That username is taken.' }, { status: 409 })
  return NextResponse.json({ username })
}
