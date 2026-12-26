import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import prisma from '@/lib/prisma'
import { AIService } from '@/lib/services/aiService'
import { refreshBillPagesById } from '@/lib/data/refreshBillPages'
import { LIMITS, takeShared } from '@/lib/rate-limit'

export const maxDuration = 60

const stored = (id: string) =>
  prisma.bill.findUnique({ where: { id }, select: { aiSummary: true, aiAnalyzedAt: true } })

// Two members opening the same new bill at once share one call.
const inFlight = new Map<string, Promise<void>>()

/**
 * POST — write the AI summary for a bill that has none. A stored summary is
 * returned as is: each run costs money, so members can fill a gap but never
 * regenerate. The nightly job (/api/sync-summaries) refreshes old ones.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth()
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await params
    const existing = await stored(id)
    if (!existing) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
    if (existing.aiSummary) {
      return NextResponse.json({ success: true, summary: existing.aiSummary, analyzedAt: existing.aiAnalyzedAt })
    }

    let job = inFlight.get(id)
    if (!job) {
      if (!(await takeShared(LIMITS.aiSummaryUser, userId)) || !(await takeShared(LIMITS.aiAll))) {
        return NextResponse.json({ error: 'Too many summaries requested right now. Try again later.' }, { status: 429 })
      }
      // Checked again: another request may have started while the limit was read.
      job = inFlight.get(id)
      if (!job) {
        job = AIService.analyzeAndSaveBill(id).finally(() => inFlight.delete(id))
        inFlight.set(id, job)
      }
    }
    await job
    await refreshBillPagesById([id])

    // Return the generated summary so the client can render it immediately,
    // instead of relying on a router.refresh() that the AISummary component's
    // mount-time useState would ignore (the "have to refresh to see it" bug).
    const bill = await stored(id)
    return NextResponse.json({
      success: true,
      summary: bill?.aiSummary ?? null,
      analyzedAt: bill?.aiAnalyzedAt ?? null,
    })
  } catch (error: any) {
    // Not a failure: Congress hasn't published a summary or text to analyze.
    if (error?.name === 'NoBillSourceError') {
      return NextResponse.json({ success: true, summary: null, noSource: true })
    }
    // Log the real cause server-side, but NEVER return it to the browser: the
    // client renders `details` verbatim, so upstream provider errors leaked to
    // visitors — an exhausted API balance showed them a literal
    // "Your credit balance is too low… go to Plans & Billing" on the bill page.
    console.error('AI analysis error:', error?.message || error)
    return NextResponse.json(
      { error: 'Analysis unavailable' },
      { status: 503 }
    )
  }
}
