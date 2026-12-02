import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { AIService } from '@/lib/services/aiService'

/**
 * GET — return the bill's stored stateImpacts (or null if not yet generated).
 * POST — (re)generate impacts via Claude from the bill's text and official
 * summary. Requires ANTHROPIC_API_KEY on the server.
 */

// Reading the bill text and scoring 51 states takes one Claude call of ~20-30s.
export const maxDuration = 60

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Public read of the stored analysis; generating one (POST) stays signed-in.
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

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: 'AI generation unavailable (ANTHROPIC_API_KEY not configured)' },
      { status: 503 },
    )
  }

  const { id } = await params
  try {
    const impacts = await AIService.analyzeStateImpact(id)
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
