// Pre-warms AI analysis (summary + pros/cons + impacts) for the most prominent
// bills that don't have a fresh analysis yet, so visitors land on an already-
// generated summary instead of waiting ~10-20s for the on-view auto-fire.
//
// Triggered by the daily GitHub Actions workflow (looped with a small batch
// size) or manually: POST /api/sync-summaries with Bearer CRON_SECRET.
//
// Each AIService.analyzeAndSaveBill() call makes one Claude (Haiku) request and
// can take 10-20s, so we process a small batch per invocation under a wall-clock
// budget and let the workflow loop until the backlog for the night is drained.
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { refreshBillPagesById } from '@/lib/data/refreshBillPages'

export const maxDuration = 60

// Ceremonial resolutions get effectively zero readership — don't spend Claude
// calls on them. Mirrors the sync-news targeting.
const CEREMONIAL = ['HRES', 'SRES', 'HCONRES', 'SCONRES']

export async function GET(req: NextRequest) {
  return POST(req)
}

export async function POST(req: NextRequest) {
  if (!checkSyncAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const body = await req.json().catch(() => ({} as Record<string, unknown>))
  // A batch runs concurrently, so it takes about as long as its slowest bill
  // (~20 s) whatever its size; up to 10 fits the 60 s function budget.
  const limit = Math.min(Math.max(Number(body.limit) || 4, 1), 10)

  const prominenceOrder = [
    { lobbyingFirmCount: { sort: 'desc' as const, nulls: 'last' as const } },
    { latestActionDate: { sort: 'desc' as const, nulls: 'last' as const } },
  ]

  // Two backlogs, in priority order:
  // 1. LEGACY-FORMAT summaries — bills analyzed before the structured
  //    TL;DR/Problem/Proposal/Impact format. These are the MOST prominent
  //    bills (earlier pre-warm did prominence-first), i.e. the pages users
  //    actually see, so reformatting them beats analyzing the long tail.
  //    They need force:true to bypass the freshness skip.
  // 2. Never-analyzed bills. (New bills are also covered on-demand by the
  //    on-view auto-fire, so deprioritizing them here loses nothing.)
  const legacyWhere = {
    aiAnalyzedAt: { not: null },
    aiSummary: { not: null },
    NOT: { aiSummary: { startsWith: 'TL;DR:' } },
    billType: { notIn: CEREMONIAL },
  }
  const unanalyzedWhere = { aiAnalyzedAt: null, billType: { notIn: CEREMONIAL } }
  // 3. Bills tried before Congress had published a summary or text (the
  //    attempt is stamped with no summary). Retried monthly, lowest priority:
  //    ~2,000 old bills that rarely get text, and a weekly sweep of them cost
  //    real free-tier CPU. Recently moved ones are retried daily (0b below).
  const awaitingSourceWhere = {
    aiSummary: null,
    aiAnalyzedAt: { lt: new Date(Date.now() - 30 * 86_400_000) },
    billType: { notIn: CEREMONIAL },
  }

  // 0. THIS WEEK'S bills first — voted on or moved in the last 8 days. They're
  //    what the Monday digest and the homepage show; prominence order (lobbying
  //    first) left 120 of the week's 129 moved bills without a summary while
  //    the job worked through older lobbied bills.
  const weekAgo = new Date(Date.now() - 8 * 86_400_000)
  const thisWeekWhere = {
    billType: { notIn: CEREMONIAL },
    OR: [{ aiAnalyzedAt: null }, { aiSummary: { not: null }, NOT: { aiSummary: { startsWith: 'TL;DR:' } } }],
    AND: [{ OR: [
      { latestActionDate: { gte: weekAgo } },
      { congressVotes: { some: { votedAt: { gte: weekAgo } } } },
    ] }],
  }
  const thisWeek = await prisma.bill.findMany({
    where: thisWeekWhere,
    orderBy: [{ latestActionDate: { sort: 'desc' as const, nulls: 'last' as const } }],
    take: limit, select: { id: true, aiAnalyzedAt: true },
  })
  const taken = thisWeek.map(b => b.id)

  // 0b. RECENT bills still waiting on Congress for text or a summary — moved
  //     in the last 30 days, last tried over a day ago. They sit at the top of
  //     /bills, so a weekly retry left them as bare titles for up to a week
  //     after the text appeared (50 of the week's bills on 2026-12-07). A retry
  //     with still no source only asks Congress.gov; it makes no Claude call.
  const monthAgo = new Date(Date.now() - 30 * 86_400_000)
  const recentAwaiting = taken.length < limit ? await prisma.bill.findMany({
    where: {
      billType: { notIn: CEREMONIAL },
      aiSummary: null,
      aiAnalyzedAt: { lt: new Date(Date.now() - 86_400_000) },
      latestActionDate: { gte: monthAgo },
      id: { notIn: taken },
    },
    orderBy: [{ latestActionDate: { sort: 'desc' as const, nulls: 'last' as const } }],
    take: limit - taken.length, select: { id: true },
  }) : []
  taken.push(...recentAwaiting.map(b => b.id))

  const legacy = taken.length < limit ? await prisma.bill.findMany({
    where: { ...legacyWhere, id: { notIn: taken } }, orderBy: prominenceOrder, take: limit - taken.length, select: { id: true },
  }) : []
  taken.push(...legacy.map(b => b.id))
  const fresh = taken.length < limit
    ? await prisma.bill.findMany({
        where: { ...unanalyzedWhere, id: { notIn: taken } }, orderBy: prominenceOrder,
        take: limit - taken.length, select: { id: true },
      })
    : []
  taken.push(...fresh.map(b => b.id))

  const awaiting = taken.length < limit
    ? await prisma.bill.findMany({
        where: { ...awaitingSourceWhere, id: { notIn: taken } }, orderBy: prominenceOrder,
        take: limit - taken.length, select: { id: true },
      })
    : []

  const candidates = [
    // force only when re-doing a legacy-format summary; a never-analyzed bill doesn't need it
    ...thisWeek.map(b => ({ id: b.id, force: b.aiAnalyzedAt !== null })),
    ...recentAwaiting.map(b => ({ id: b.id, force: true })),
    ...legacy.map(b => ({ id: b.id, force: true })),
    ...fresh.map(b => ({ id: b.id, force: false })),
    ...awaiting.map(b => ({ id: b.id, force: true })),
  ]

  const [legacyBacklog, unanalyzedBacklog] = await Promise.all([
    prisma.bill.count({ where: legacyWhere }),
    prisma.bill.count({ where: unanalyzedWhere }),
  ])

  const { AIService } = await import('@/lib/services/aiService')
  let processed = 0
  let failed = 0
  let noSource = 0

  // The batch runs concurrently: one Claude call is 10-20 s, so one-at-a-time
  // capped the nightly job at ~185 bills against a 6,800-bill backlog.
  await Promise.all(candidates.map(async bill => {
    try {
      await AIService.analyzeAndSaveBill(bill.id, { force: bill.force })
      await refreshBillPagesById([bill.id])
      processed++
    } catch (e) {
      // No published summary or text yet: handled (stamped for a retry —
      // next day if it moved in the last 30 days, else next month), and counted as processed so the nightly loop doesn't stop on
      // a batch that happens to be all unpublished bills.
      if ((e as Error)?.name === 'NoBillSourceError') { noSource++; processed++; return }
      failed++
      console.error(`[sync-summaries] ${bill.id} failed:`, (e as Error)?.message || e)
    }
  }))

  return NextResponse.json({
    success: true,
    considered: candidates.length,
    processed,
    noSource,
    failed,
    // backlogs measured before this run
    legacyBacklog: Math.max(legacyBacklog - processed, 0),
    remaining: unanalyzedBacklog,
    elapsedMs: Date.now() - started,
  })
}
