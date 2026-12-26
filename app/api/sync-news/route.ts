// Syncs congressional press coverage into BillNewsArticle from curated, balanced
// RSS feeds (see lib/api/rss.ts). Lean labels are trustworthy by construction.
// Triggered by cron or manually: POST /api/sync-news with Bearer CRON_SECRET.
//
// Articles are stored as general congressional coverage (billId = null) and
// additionally linked to a specific bill when the article text cites a bill
// code (e.g. "HR 1234"). The /news page shows the full pool; bill-page cards
// show only the linked ones. Page renders read the DB; never hit feeds live.
//
// AI linking (SHADOW MODE, Dec 2026): most coverage describes a bill ("the
// permitting reform bill") without citing it, so stories with no exact match
// get a second pass: a keyword shortlist of recently-active bills, then Claude
// picks one or none, then rule checks (lib/news-bill-link.ts). The pick is
// stored in suggestedBillId, which nothing displays, until a review of the
// suggestions shows they're accurate enough to publish into billId.

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { getCongressionalNewsFromRss } from '@/lib/api/rss'
import { getNewsdataCongressional } from '@/lib/api/news'
import { billCodeKeys } from '@/lib/news-match'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { refreshBillPagesById } from '@/lib/data/refreshBillPages'
import { callClaude } from '@/lib/services/aiService'
import { billTldr } from '@/lib/data/billTldr'
import { plainAction } from '@/lib/utils/latestAction'
import { formatBillCode } from '@/lib/data/repVotes'
import {
  shortlistBills, buildLinkPrompt, parseLinkReply, checkPick,
  LINK_SYSTEM_PROMPT, type LinkCandidate,
} from '@/lib/news-bill-link'

// Per run: stories checked by the AI pass, and the time it may use (the route
// has 60s in all). Unchecked stories wait for the next nightly run.
const AI_LINK_BUDGET = 60
// Counted from the start of the request, so feed fetching and storing come first
// and the whole run stays inside maxDuration.
const AI_LINK_DEADLINE_MS = 45_000
const AI_CONCURRENCY = 5
// A call can start right at the deadline and must still end inside 60 s.
const AI_LINK_TIMEOUT_MS = 12_000

export const maxDuration = 60

export async function GET(req: NextRequest) {
  return POST(req)
}

export async function POST(req: NextRequest) {
  const started = Date.now()
  if (!checkSyncAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 1. Pull balanced congressional coverage. RSS is primary (free, reliable,
  //    balanced by construction); Newsdata is a backup/supplement that keeps
  //    the feed alive if feeds fail. Merge, RSS winning on duplicate URLs.
  const [rss, newsdata] = await Promise.all([
    getCongressionalNewsFromRss(14),
    getNewsdataCongressional(14),
  ])
  const seenUrls = new Set<string>()
  const articles = [...rss, ...newsdata].filter(a => {
    if (seenUrls.has(a.url)) return false
    seenUrls.add(a.url)
    return true
  })

  // Health floor: a healthy run pulls dozens of articles. A low count means
  // feeds are failing — surface it in logs (response also reports the counts).
  const FLOOR = 20
  if (articles.length < FLOOR) {
    console.error(`[sync-news] LOW YIELD: ${articles.length} articles (rss=${rss.length}, newsdata=${newsdata.length}) — feeds may be failing`)
  }

  // 2. Build lookup maps for linking (cheap: ~3k rows)
  const bills = await prisma.bill.findMany({
    select: { id: true, billType: true, billNumber: true, congress: true, shortTitle: true, title: true },
    // Ascending congress so the newest Congress overwrites older entries below:
    // bill numbers restart each Congress, so "H.R. 1234" is ambiguous and the
    // current Congress is what a news article almost certainly means.
    orderBy: { congress: 'asc' },
  })
  const byCode = new Map<string, string>()
  const byTitle: Array<{ title: string; id: string }> = []
  for (const b of bills) {
    byCode.set(`${b.billType.toUpperCase()}${b.billNumber}`, b.id)
    // Most coverage names a bill ("the Epstein Files Transparency Act"), never
    // its number — only 3 of 1,479 stored articles contained a bill code, so
    // code-matching alone left the per-bill news card empty on every page.
    // NB: shortTitle is currently null for every row, so `title` is what
    // actually carries the popular name; prefer shortTitle if it's ever synced.
    // The length floor keeps short/generic names ("DLARA") from false-matching,
    // and a full-phrase containment match is strong evidence of relevance.
    const t = (b.shortTitle ?? b.title)?.trim()
    if (t && t.length >= 18) byTitle.push({ title: t.toLowerCase(), id: b.id })
  }
  // Longest first so "American Music Fairness Act" wins over "Fairness Act".
  byTitle.sort((a, b) => b.title.length - a.title.length)

  const isUnmatched = (a: Article) => {
    const haystack = `${a.title} ${a.description ?? ''}`
    return !billCodeKeys(haystack).some(c => byCode.has(c)) &&
      !byTitle.some(t => haystack.toLowerCase().includes(t.title))
  }

  // AI-only backfill ({"aiBackfill": N}, manual workflow): skip storing and
  // pruning, and spend the whole run on the shadow AI pass over up to N stories
  // that are already stored, unlinked and unchecked. Re-reading them from the
  // feeds keeps their summaries, so they're judged exactly as a nightly run
  // would judge them. Still writes only suggestedBillId, never billId.
  const body = await req.json().catch(() => null)
  const backfill = Math.min(Math.max(Math.floor(Number(body?.aiBackfill) || 0), 0), AI_LINK_BUDGET)
  if (backfill > 0) {
    const pending = await (prisma as any).billNewsArticle.findMany({
      where: { url: { in: articles.map(a => a.url) }, billId: null, linkCheckedAt: null },
      select: { url: true },
    })
    const pendingUrls = new Set(pending.map((p: { url: string }) => p.url))
    const pool = articles.filter(a => pendingUrls.has(a.url) && isUnmatched(a))
    const ai = await suggestLinks(started + 55_000, pool, backfill)
    return NextResponse.json({
      success: true, mode: 'aiBackfill', requested: backfill,
      articlesFetched: articles.length, eligible: pool.length, aiLinking: ai,
    })
  }

  let stored = 0
  let linked = 0
  let errors = 0

  // Store in bulk. Upserting ~400 stories one by one used most of the run's
  // time, leaving the AI pass seconds for 5-7 stories a night. Now: one read of
  // what's stored, one insert for new stories, and writes only for stored
  // stories whose link or headline actually changed (usually none).
  const existing: Array<{ url: string; billId: string | null; linkMethod: string | null; title: string; source: string; lean: string }> =
    await (prisma as any).billNewsArticle.findMany({
      where: { url: { in: articles.map(a => a.url) } },
      select: { url: true, billId: true, linkMethod: true, title: true, source: true, lean: true },
    })
  const byUrl = new Map(existing.map(e => [e.url, e]))
  const fresh: any[] = []
  const changed: Array<{ url: string; data: Record<string, unknown> }> = []

  for (const a of articles) {
    // Link to the first cited bill we recognize, else store as general (null).
    // Bill code is the stronger signal, so try it before the title match.
    const haystack = `${a.title} ${a.description ?? ''}`
    const codes = billCodeKeys(haystack)
    let billId = codes.map(c => byCode.get(c)).find(Boolean) ?? null
    if (!billId) {
      const lower = haystack.toLowerCase()
      billId = byTitle.find(t => lower.includes(t.title))?.id ?? null
    }
    if (billId) linked++
    const linkMethod = billId ? (codes.length > 0 && codes.some(c => byCode.get(c) === billId) ? 'code' : 'title') : null

    const row = { billId, linkMethod, title: a.title, source: a.source, lean: a.lean }
    const prev = byUrl.get(a.url)
    if (!prev) {
      fresh.push({ ...row, url: a.url, publishedAt: new Date(a.publishedAt) })
    } else if (prev.billId !== billId || prev.linkMethod !== linkMethod || prev.title !== a.title ||
               prev.source !== a.source || prev.lean !== a.lean) {
      changed.push({ url: a.url, data: row })
    } else {
      stored++ // already stored as-is
    }
  }

  if (fresh.length > 0) {
    try {
      const r = await (prisma as any).billNewsArticle.createMany({ data: fresh, skipDuplicates: true })
      stored += r.count
    } catch (e) {
      errors += fresh.length
      console.error('[sync-news] insert failed:', e)
    }
  }
  for (let i = 0; i < changed.length; i += 10) {
    const results = await Promise.allSettled(changed.slice(i, i + 10).map(c =>
      (prisma as any).billNewsArticle.update({ where: { url: c.url }, data: c.data })))
    for (const r of results) r.status === 'fulfilled' ? stored++ : errors++
  }

  // Bill pages list their linked coverage. (suggestLinks below only stores
  // suggestions, which no page shows yet.)
  await refreshBillPagesById([
    ...fresh.map(f => f.billId),
    ...changed.flatMap(c => [c.data.billId, byUrl.get(c.url)?.billId]),
  ])

  const ai = await suggestLinks(started + AI_LINK_DEADLINE_MS, articles.filter(isUnmatched))

  // Prune coverage older than 30 days (RSS is a rolling window)
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const pruned = await (prisma as any).billNewsArticle.deleteMany({
    where: { publishedAt: { lt: cutoff } },
  })

  return NextResponse.json({
    success: true,
    timestamp: new Date().toISOString(),
    articlesFetched: articles.length,
    fromRss: rss.length,
    fromNewsdata: newsdata.length,
    stored,
    linkedToBills: linked,
    pruned: pruned.count,
    errors,
    aiLinking: ai,
  })
}

type Article = Awaited<ReturnType<typeof getCongressionalNewsFromRss>>[number]

/**
 * Shadow-mode AI pass over stories with no exact bill match that haven't been
 * checked before. Writes suggestedBillId (null = checked, no bill) and
 * linkCheckedAt; never touches billId. Failures leave a story unchecked so the
 * next run retries it.
 */
async function suggestLinks(deadline: number, unmatched: Article[], budget = AI_LINK_BUDGET) {
  const report = { checked: 0, suggested: 0, noShortlist: 0, droppedLookAlike: 0, droppedDate: 0, failed: 0, skipped: '' }
  if (!process.env.ANTHROPIC_API_KEY) { report.skipped = 'no ANTHROPIC_API_KEY'; return report }
  if (unmatched.length === 0) return report

  const done = await (prisma as any).billNewsArticle.findMany({
    where: { url: { in: unmatched.map(a => a.url) }, linkCheckedAt: { not: null } },
    select: { url: true },
  })
  const doneUrls = new Set(done.map((d: { url: string }) => d.url))
  const todo = unmatched.filter(a => !doneUrls.has(a.url)).slice(0, budget)
  if (todo.length === 0) return report

  // Bills with action in the last 30 days: what current coverage is about.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const rows = await prisma.bill.findMany({
    where: { latestActionDate: { gte: since }, NOT: { title: { startsWith: 'Providing for the appointment' } } },
    select: {
      id: true, billType: true, billNumber: true, title: true, shortTitle: true, aiSummary: true,
      status: true, latestActionText: true, latestActionDate: true, introducedDate: true,
    },
  })
  const candidates: LinkCandidate[] = rows.map(b => ({
    id: b.id,
    code: `${b.billType}${b.billNumber}`.toUpperCase(),
    label: formatBillCode(b.billType, b.billNumber),
    name: b.shortTitle || b.title,
    summary: billTldr(b.aiSummary),
    status: b.status,
    latestAction: plainAction(b.latestActionText) ?? b.latestActionText,
    latestActionDate: b.latestActionDate ? b.latestActionDate.toISOString().slice(0, 10) : null,
    introducedDate: b.introducedDate.toISOString(),
  }))

  const checkOne = async (a: Article) => {
    const shortlist = shortlistBills(`${a.title} ${a.description ?? ''}`, candidates)
    let suggested: string | null = null
    if (shortlist.length === 0) {
      report.noShortlist++
    } else {
      // Room for any thinking plus a sentence of reasoning before the JSON: at
      // 60 tokens Haiku 4.5's replies were cut off and thrown away (56 of 60 on
      // 2026-12-07), and Sonnet 5.5's thinking counts toward this cap too.
      // parseLinkReply takes the first {...} wherever it appears.
      const reply = await callClaude(buildLinkPrompt(a, shortlist), LINK_SYSTEM_PROMPT, true, 2000, AI_LINK_TIMEOUT_MS)
      const pick = parseLinkReply(reply, shortlist)
      if (pick) {
        const checked = checkPick(pick, shortlist, a)
        if (checked.dropped === 'look-alike') report.droppedLookAlike++
        if (checked.dropped === 'date') report.droppedDate++
        suggested = checked.pick?.id ?? null
      }
    }
    await (prisma as any).billNewsArticle.update({
      where: { url: a.url },
      data: { suggestedBillId: suggested, linkCheckedAt: new Date() },
    })
    report.checked++
    if (suggested) report.suggested++
  }

  for (let i = 0; i < todo.length && Date.now() < deadline; i += AI_CONCURRENCY) {
    const batch = todo.slice(i, i + AI_CONCURRENCY)
    const results = await Promise.allSettled(batch.map(checkOne))
    for (const r of results) {
      if (r.status === 'rejected') {
        report.failed++
        console.error('[sync-news] AI link check failed:', r.reason)
      }
    }
  }
  return report
}
