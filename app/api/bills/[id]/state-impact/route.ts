import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { AIService } from '@/lib/services/aiService'
import { LIMITS, takeShared, clientIp } from '@/lib/rate-limit'

/**
 * GET — return the bill's stored stateImpacts (or null if not yet generated).
 * POST — fill in a missing map via Claude from the bill's text and official
 * summary (rate-limited). A stored map is returned as is, signed in or not:
 * members used to be able to rewrite it, and pay for it, without limit.
 * Requires ANTHROPIC_API_KEY on the server.
 */

// Reading the bill text and scoring 51 states takes one Claude call of ~20-30s.
export const maxDuration = 60

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Public read of the stored analysis.
  const { id } = await params
  const bill = await prisma.bill.findUnique({
    where: { id },
    select: { stateImpacts: true, stateImpactsAt: true },
  })
  if (!bill) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })

  return NextResponse.json({
    stateImpacts: bill.stateImpacts ?? null,
    generatedAt: bill.stateImpactsAt,
  })
}

// Signed-out visitors can generate a map too (the site is open to everyone),
// but only for a bill that has none, so the cost is at most one Claude call
// per bill. Limits are in lib/rate-limit.ts.
async function withinLimits(userId: string | null, req: NextRequest): Promise<boolean> {
  const own = userId
    ? await takeShared(LIMITS.aiMapUser, userId)
    : await takeShared(LIMITS.aiMapVisitor, clientIp(req.headers)) && await takeShared(LIMITS.aiMapAllVisitors)
  return own && takeShared(LIMITS.aiAll)
}
// Two visitors opening the same new bill at once share one call.
const inFlight = new Map<string, Promise<Awaited<ReturnType<typeof AIService.analyzeStateImpact>>>>()

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth()

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: 'AI generation unavailable (ANTHROPIC_API_KEY not configured)' },
      { status: 503 },
    )
  }

  const { id } = await params
  try {
    const stored = await prisma.bill.findUnique({
      where: { id },
      select: { stateImpacts: true, stateImpactsAt: true },
    })
    if (!stored) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
    if (stored.stateImpacts) {
      return NextResponse.json({ stateImpacts: stored.stateImpacts, generatedAt: stored.stateImpactsAt })
    }
    if (!inFlight.has(id) && !(await withinLimits(userId, req))) {
      return NextResponse.json(
        { error: `Too many impact maps requested right now. Try again later${userId ? '' : ', or sign in'}.` },
        { status: 429 },
      )
    }

    let job = inFlight.get(id)
    if (!job) {
      job = AIService.analyzeStateImpact(id).finally(() => inFlight.delete(id))
      inFlight.set(id, job)
    }
    const impacts = await job
    return NextResponse.json({ stateImpacts: impacts, generatedAt: new Date() })
  } catch (e: any) {
    // Not a failure: Congress hasn't published text or a summary to read.
    if (e?.name === 'NoBillSourceError') {
      return NextResponse.json({ stateImpacts: null, noSource: true })
    }
    // Log the cause, but don't show provider/internal messages to visitors.
    console.error('State impact generation failed:', e)
    return NextResponse.json({ error: 'Impact analysis unavailable right now' }, { status: 503 })
  }
}
