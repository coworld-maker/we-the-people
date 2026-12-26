import prisma from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { POLICY_AREAS, isValidPolicyArea, type PolicyArea } from '@/lib/data/policy-areas'
import {
  getStateImpactsForPolicyArea, ALL_STATES as ALL_STATE_CODES, TIER_SCORE, normalizeForQuote, stateMentions, type TieredImpact,
} from '@/lib/data/state-impact-weights'

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages'

/**
 * Currently-pinned Claude model.
 *
 * ⚠️ Anthropic retires snapshot model IDs (~6 months notice). When this stops
 * working you'll see a 404 not_found_error from the API — the catch in
 * callClaude() detects that and surfaces a clear error message naming
 * THIS constant as the thing to update.
 *
 * Check status anytime with:  npm run check:model
 * Deprecation schedule:        https://platform.claude.com/docs/en/about-claude/model-deprecations
 * Current models list:         https://platform.claude.com/docs/en/about-claude/models/overview
 */
export const CLAUDE_MODEL = 'claude-sonnet-5-5'

// Sonnet 5.5 thinks before answering unless told otherwise, and that thinking
// counts toward max_tokens. These calls summarize or pick from text we hand
// it, so 'low' (usually no thinking on a simple request) is enough.
const CLAUDE_EFFORT = 'low'

// Skip AI regen when an analysis is fresher than this AND the bill's status
// hasn't changed since (status change is what actually matters substantively).
const ANALYSIS_STALENESS_DAYS = 30
const NO_SOURCE_RETRY_MS = 20 * 3600 * 1000 // under a day, so a nightly run isn't skipped

/**
 * Thrown when a bill has neither an official summary nor published text, so
 * there is nothing to analyze. Before Dec 2026 we analyzed anyway and the
 * model wrote summaries, pros/cons and impacts from the TITLE ALONE — e.g.
 * a permitting-reform bill described as "jobs and affordability through
 * unspecified measures". No source, no analysis.
 */
export class NoBillSourceError extends Error {
  constructor(billId: string) {
    super(`No official summary or bill text published yet for ${billId}`)
    this.name = 'NoBillSourceError'
  }
}

interface AIAnalysis {
  summary: string
  // Structured summary fields (composed into `summary` for storage).
  // Optional so older responses / partial outputs still parse.
  tldr?: string
  problem?: string
  proposal?: string
  impact?: string
  pros: Array<{ title: string; description: string; category: string }>
  cons: Array<{ title: string; description: string; category: string }>
  impacts: Array<{
    category: string; demographic: string; impactType: string
    shortDescription: string; detailedAnalysis: string
    affectedGroups: string[]; confidence: number
  }>
}

/**
 * Call Claude. When `cacheSystemPrompt` is true (default for our stable
 * system prompts) we send the system block with `cache_control` so that
 * repeated calls within the 5-minute cache window are charged at 10% of
 * the system-prompt input tokens. Big win when the same prompt analyzes
 * many bills in a row.
 *
 * Gives up after `timeoutMs`. Most routes that call this are cut off at 60 s,
 * and stopping first lets them report the failure.
 */
export async function callClaude(prompt: string, systemPrompt: string, cacheSystemPrompt = true, maxTokens = 8000, timeoutMs = 50_000): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY environment variable is not set')

  const body: any = {
    model: CLAUDE_MODEL,
    // A ceiling, not a target: it has to fit any thinking plus the reply.
    max_tokens: maxTokens,
    output_config: { effort: CLAUDE_EFFORT },
    // If a safety check declines the request, the API retries it on an
    // earlier model itself (Anthropic's default routing), when it can.
    fallbacks: 'default',
    system: cacheSystemPrompt
      ? [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
      : systemPrompt,
    messages: [{ role: 'user', content: prompt }],
  }

  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!response.ok) {
    const errorText = await response.text()
    console.error(`Claude API ${response.status}:`, errorText)
    // Specifically detect a retired-model 404 and surface an actionable hint
    // pointing at the single line that needs updating.
    if (response.status === 404 && /model.*not_found_error|model:\s*['"]?[\w.-]+['"]?/i.test(errorText)) {
      throw new Error(
        `Claude model "${CLAUDE_MODEL}" appears to be retired. ` +
        `Update CLAUDE_MODEL in lib/services/aiService.ts to a current model from ` +
        `https://platform.claude.com/docs/en/about-claude/models/overview — ` +
        `you can also run \`npm run check:model\` to see the current status.`,
      )
    }
    throw new Error(`Claude API returned ${response.status}: ${errorText.substring(0, 200)}`)
  }

  const data = await response.json()
  console.log('Claude API responded, content blocks:', data.content?.length)

  // Declined by a safety check (and not rescued by the fallback): any text is
  // partial or absent, so never store it.
  if (data.stop_reason === 'refusal') {
    throw new Error(`Claude declined the request (${data.stop_details?.category ?? 'no category'})`)
  }
  if (!data.content || data.content.length === 0) {
    throw new Error('Claude returned empty response')
  }
  // A reply cut off at max_tokens is incomplete, and for JSON callers unparseable.
  if (data.stop_reason === 'max_tokens') {
    throw new Error(`Claude reply hit max_tokens (${maxTokens}) and was cut off`)
  }

  return data.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
}

export class AIService {
  /**
   * The source material every analysis must be written from: the bill's
   * published text and the official CRS summary. Fetches (and saves)
   * whichever we don't have yet. Throws NoBillSourceError when Congress has
   * published neither — there is nothing to analyze but the title.
   */
  private static async loadSources(bill: {
    id: string; congress: string; billType: string; billNumber: string
    fullText: string | null; summary: string | null
  }): Promise<{ fullText: string | null; officialSummary: string | null }> {
    let fullText = bill.fullText
    if (!fullText) {
      try {
        const { BillService } = await import('@/lib/services/billService')
        fullText = await BillService.fetchAndSaveBillText(bill.id)
      } catch {
        console.warn(`Could not fetch bill text for ${bill.id}`)
      }
    }
    let officialSummary = bill.summary
    if (!officialSummary) {
      try {
        const { CongressAPI } = await import('@/lib/api/congress')
        officialSummary = await CongressAPI.getLatestSummary(parseInt(bill.congress), bill.billType, bill.billNumber)
        if (officialSummary) {
          await prisma.bill.update({ where: { id: bill.id }, data: { summary: officialSummary } })
        }
      } catch {
        console.warn(`Could not fetch official summary for ${bill.id}`)
      }
    }
    if (!fullText && !officialSummary) throw new NoBillSourceError(bill.id)
    return { fullText, officialSummary }
  }

  static async analyzeBill(billId: string): Promise<AIAnalysis> {
    const bill = await prisma.bill.findUnique({ where: { id: billId } })
    if (!bill) throw new Error('Bill not found')

    const { fullText, officialSummary } = await this.loadSources(bill)
    bill.summary = officialSummary

    const truncatedText = fullText && fullText.length > 6000
      ? fullText.substring(0, 6000) + '\n[... truncated ...]'
      : fullText

    const billContext = [
      `Title: ${bill.title}`,
      bill.shortTitle ? `Short Title: ${bill.shortTitle}` : '',
      `Bill: ${bill.billType} ${bill.billNumber} (Congress ${bill.congress})`,
      `Status: ${bill.status}`,
      `Origin: ${bill.originChamber}`,
      `Policy Area: ${bill.policyArea || 'Not specified'}`,
      `Introduced: ${bill.introducedDate.toISOString().split('T')[0]}`,
      `Latest Action: ${bill.latestActionText || 'None'}`,
      // Official CRS summaries of big bills run to 100k+ characters; cap it.
      `Summary: ${bill.summary ? (bill.summary.length > 12000 ? bill.summary.slice(0, 12000) + ' [… truncated]' : bill.summary) : 'No official summary'}`,
      `Subjects: ${bill.subjects?.length ? bill.subjects.join(', ') : 'None'}`,
      truncatedText ? `\nFull Bill Text:\n${truncatedText}` : '',
    ].filter(Boolean).join('\n')

    const systemPrompt = `You are a nonpartisan civic education analyst helping Americans understand legislation. Be balanced, factual, fair. Never take sides. Respond ONLY with valid JSON — no markdown, no backticks, no text outside the JSON.`

    // Structured, scannable summary (user-tested: walls of prose lose readers;
    // TL;DR + Problem/Proposal/Impact with hard word caps keeps it consumable).
    // Always generated — the official CRS summary stays available separately in
    // the UI, so we no longer substitute its dense prose for the AI summary.
    const prompt = `Analyze this bill. Return ONLY valid JSON:

${billContext}

JSON structure:
{"tldr":"What this bill does in ONE sentence, max 20 words","problem":"The problem or situation the bill responds to, max 40 words","proposal":"What the bill actually does/changes, max 40 words","impact":"Who is affected and how, max 40 words","pros":[{"title":"Short title","description":"2-3 sentences","category":"Economy|Environment|Healthcare|Education|Security|Rights|Infrastructure|Other"}],"cons":[{"title":"Short title","description":"2-3 sentences","category":"Economy|Environment|Healthcare|Education|Security|Rights|Infrastructure|Other"}],"impacts":[{"category":"Economic|Social|Environmental|Healthcare|Education|Security|Infrastructure","demographic":"e.g. Small Business Owners","impactType":"positive|negative|neutral","shortDescription":"One sentence","detailedAnalysis":"2-3 sentences","affectedGroups":["Group1"],"confidence":75}]}

Write tldr/problem/proposal/impact in plain 8th-grade English — short sentences, no jargon, respect the word caps strictly. Provide 3-4 pros, 3-4 cons, 4-5 impacts. Be balanced.

Base every statement on the official summary and bill text above, not on the title: titles are often promotional and can misdescribe the bill. Don't invent provisions, numbers or effects the text doesn't support.

Describe what the bill does or would do, never what Congress did with it. Don't write "Congress rejects", "Congress approves", "the Senate passes" or similar: a bill can fail, and its votes and status are shown separately. Start tldr with the action itself. For a resolution of disapproval, write "Would overturn the EPA rule on …", not "Congress votes to reject …"; for a settlement bill, "Approves the water rights settlement for …".`

    const raw = await callClaude(prompt, systemPrompt)

    let cleaned = raw.trim()
    // Strip markdown code fences
    cleaned = cleaned.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '')

    let analysis: AIAnalysis
    try {
      analysis = JSON.parse(cleaned)
    } catch (e) {
      console.error('JSON parse failed. First 500 chars:', cleaned.substring(0, 500))
      throw new Error('AI response was not valid JSON')
    }

    if (!Array.isArray(analysis.pros) || !Array.isArray(analysis.cons)) {
      throw new Error('AI response missing required fields')
    }

    // Compose the structured fields into the stored summary string. The labeled
    // format is what AISummary.tsx parses into scannable sections; a legacy
    // prose summary (or CRS fallback) renders as plain paragraphs.
    if (analysis.tldr && analysis.problem && analysis.proposal && analysis.impact) {
      analysis.summary = [
        `TL;DR: ${analysis.tldr.trim()}`,
        `Problem: ${analysis.problem.trim()}`,
        `Proposal: ${analysis.proposal.trim()}`,
        `Impact: ${analysis.impact.trim()}`,
      ].join('\n\n')
    } else if (!analysis.summary) {
      analysis.summary = bill.summary || ''
    }

    return analysis
  }

  /**
   * Analyze + persist. Skips regeneration when:
   *   - aiAnalyzedAt is within ANALYSIS_STALENESS_DAYS, AND
   *   - Congress hasn't acted on the bill since
   * If the last attempt found nothing published to read, it is retried at most
   * once a day.
   *
   * Pass `force: true` to bypass the freshness check.
   */
  static async analyzeAndSaveBill(billId: string, opts: { force?: boolean } = {}): Promise<void> {
    if (!opts.force) {
      const existing = await prisma.bill.findUnique({
        where: { id: billId },
        select: { aiSummary: true, aiAnalyzedAt: true, latestActionDate: true },
      })
      if (existing?.aiAnalyzedAt) {
        const analyzedAt = existing.aiAnalyzedAt.getTime()
        const ageMs = Date.now() - analyzedAt
        // Not the row's updatedAt: the nightly sync moves that without the bill
        // having changed, and each time the analysis was paid for again.
        if (existing.aiSummary) {
          const fresh = ageMs < ANALYSIS_STALENESS_DAYS * 24 * 3600 * 1000
          const noNewAction = (existing.latestActionDate?.getTime() ?? 0) <= analyzedAt
          if (fresh && noNewAction) return
        } else if (ageMs < NO_SOURCE_RETRY_MS) {
          throw new NoBillSourceError(billId)
        }
      }
    }

    let analysis: AIAnalysis
    try {
      analysis = await this.analyzeBill(billId)
    } catch (e) {
      if (e instanceof NoBillSourceError) {
        // Nothing to analyze yet. Remove any earlier analysis (it can only
        // have come from the title) and stamp the attempt, so the nightly job
        // retries this bill later instead of every run.
        await prisma.$transaction([
          prisma.bill.update({ where: { id: billId }, data: { aiSummary: null, aiAnalyzedAt: new Date() } }),
          prisma.proCon.deleteMany({ where: { billId, source: 'ai' } }),
          prisma.impact.deleteMany({ where: { billId } }),
        ])
      }
      throw e
    }

    // Save pros & cons + impacts in two batched writes rather than a create()
    // per row in a loop — fewer round-trips, less time spent after the LLM call.
    const proConRows = [
      ...analysis.pros.map(p => ({ ...p, type: 'pro' })),
      ...analysis.cons.map(c => ({ ...c, type: 'con' })),
    ].map(item => ({
      billId, type: item.type, title: item.title, description: item.description,
      category: item.category || 'Other', source: 'ai',
    }))

    const impactRows = (analysis.impacts || []).map(impact => ({
      billId, category: impact.category || 'Social', demographic: impact.demographic,
      impactType: impact.impactType || 'neutral', shortDescription: impact.shortDescription,
      detailedAnalysis: impact.detailedAnalysis, affectedGroups: impact.affectedGroups || [],
      // Store null when the model omits it. This was `|| 70`, which turned a
      // missing value into a plausible-looking one indistinguishable from a
      // reported one — the same defect as the LDA `?? 0` that overwrote
      // verified counts with zeros (see lib/api/lda.ts null semantics).
      // Impact.confidence is Float? precisely so the unknown can be stored.
      // Note this is the MODEL rating its own output, not an evidentiary
      // measure; the UI must say so (components/bills/ImpactPanel).
      // Rounded: the production column is an integer, and a fraction would fail
      // the whole save.
      confidence: typeof impact.confidence === 'number' ? Math.round(impact.confidence) : null,
    }))

    // All or nothing: a failure partway used to leave a new summary with no
    // pros and cons, and two runs at once left two sets.
    await prisma.$transaction([
      prisma.bill.update({
        where: { id: billId },
        data: { aiSummary: analysis.summary, aiAnalyzedAt: new Date() },
      }),
      prisma.proCon.deleteMany({ where: { billId, source: 'ai' } }),
      prisma.impact.deleteMany({ where: { billId } }),
      prisma.proCon.createMany({ data: proConRows }),
      prisma.impact.createMany({ data: impactRows }),
    ])

    console.log(`✓ Saved analysis for bill ${billId}: ${analysis.pros.length} pros, ${analysis.cons.length} cons, ${analysis.impacts?.length || 0} impacts`)
  }

  /**
   * Classify a bill into one of the standard CRS policy areas based on its
   * title, summary, and subjects. Returns the picked policy area, or null
   * if the model declined (e.g. truly ambiguous bill).
   */
  static async categorizeBill(billId: string): Promise<PolicyArea | null> {
    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      select: { title: true, shortTitle: true, summary: true, subjects: true, billType: true, billNumber: true },
    })
    if (!bill) throw new Error('Bill not found')

    const description = [
      bill.shortTitle && bill.shortTitle !== bill.title ? `Short title: ${bill.shortTitle}` : null,
      bill.summary,
      bill.subjects.length > 0 ? `Subjects: ${bill.subjects.join(', ')}` : null,
    ].filter(Boolean).join('\n\n')

    const systemPrompt = `You categorize U.S. federal bills into a single Congressional Research Service (CRS) policy area. You MUST choose exactly one label from this fixed list:

${POLICY_AREAS.map(a => `- ${a}`).join('\n')}

Respond with ONLY the exact label and nothing else — no quotes, no punctuation, no explanation. If a bill genuinely spans multiple areas, pick the dominant one. If a bill is truly impossible to categorize, respond with exactly: NONE`

    const userPrompt = `Bill: ${bill.billType} ${bill.billNumber} — ${bill.title}\n\n${description || '(no description)'}`

    const raw = (await callClaude(userPrompt, systemPrompt)).trim()
    if (raw === 'NONE') return null
    if (!isValidPolicyArea(raw)) {
      // Try a loose match — Claude occasionally adds trailing punctuation
      const cleaned = raw.replace(/[."']+$/, '').trim()
      if (!isValidPolicyArea(cleaned)) {
        console.warn(`Categorizer returned unknown label "${raw}" for bill ${billId}`)
        return null
      }
      await prisma.bill.update({ where: { id: billId }, data: { policyArea: cleaned, policyAreaSource: 'ai' } })
      return cleaned
    }

    await prisma.bill.update({ where: { id: billId }, data: { policyArea: raw, policyAreaSource: 'ai' } })
    return raw
  }

  /**
   * Sort every state into an impact tier for a bill (see ImpactTier in
   * lib/data/state-impact-weights.ts): "named" in the bill, "sector" exposure,
   * or "none". Returns 2-letter code → { tier, score, reason, quote? }.
   *
   * Written from the bill's own text and official summary (loadSources); with
   * neither there is no map. Until Dec 2026 this returned a 0–1 score per state,
   * first from a fixed per-policy-area table (every environmental bill: AK 85%)
   * and then from the model, whose percentages were guesses on a scale. Tiers
   * replace them, and each tier is checked here before it's stored.
   */
  static async analyzeStateImpact(billId: string): Promise<Record<string, TieredImpact>> {
    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      select: {
        id: true, congress: true, title: true, shortTitle: true, summary: true, fullText: true,
        policyArea: true, subjects: true, billType: true, billNumber: true,
      },
    })
    if (!bill) throw new Error('Bill not found')

    let sources: { fullText: string | null; officialSummary: string | null }
    try {
      sources = await this.loadSources(bill)
    } catch (e) {
      // Nothing published to read: drop any earlier map, which could only
      // have come from the title or the policy-area table.
      if (e instanceof NoBillSourceError) {
        await prisma.bill.update({ where: { id: billId }, data: { stateImpacts: Prisma.DbNull, stateImpactsAt: null } })
      }
      throw e
    }

    const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n) + ' [… truncated]' : s)

    // Background exposure from public sector data, highest first.
    const exposure = getStateImpactsForPolicyArea(bill.policyArea)
    const background = exposure
      ? Object.entries(exposure)
          .filter(([, v]) => v.score >= 0.5)
          .sort((a, b) => b[1].score - a[1].score)
          .map(([code, v]) => `${code}: ${v.reason}`)
          .join('\n')
      : ''

    // At most 40 passages (~13k chars) so a bill naming every state stays in budget.
    const mentions = sources.fullText ? stateMentions(sources.fullText).slice(0, 40) : []

    const description = [
      sources.officialSummary && `Official summary (Congressional Research Service):\n${cap(plain(sources.officialSummary), 6000)}`,
      sources.fullText && `Bill text:\n${cap(sources.fullText, 12000)}`,
      // Long bills are cut above; these are found in the whole text, so a state
      // named on page 300 still reaches the model.
      mentions.length > 0 && `Passages anywhere in the bill text that name a state (quote from these or the text above):\n${mentions.map(m => `[${m.code}] …${m.passage}…`).join('\n')}`,
      bill.policyArea && `Policy area: ${bill.policyArea}`,
      bill.subjects.length > 0 && `Subjects: ${bill.subjects.join(', ')}`,
      background && `Background — states with large existing exposure to this policy area, from USDA/EIA/BLM/Census/BLS data. Use a state's exposure ONLY where the bill's provisions actually reach that sector or place:\n${background}`,
    ].filter(Boolean).join('\n\n')

    const systemPrompt = `You are a nonpartisan policy analyst. Identify which U.S. states a federal bill reaches specifically, based ONLY on what the bill's text and official summary say. Do not infer political support, and do not estimate magnitudes.

Put a state in one of two tiers, or leave it out:
- "named": the bill's text names the state, or a place, facility, tribe or body of water in it. Give "quote": an exact excerpt of 3-25 words copied from the bill text or summary that shows it. No quote, no "named".
- "sector": a provision reaches an industry, land type or population that the Background lists as a large share of that state. Only states in the Background list can be "sector".
Leave out every other state, including when the bill applies the same way everywhere. Most bills name no state; returning an empty list is normal.

Each "reason" (under 90 characters) names the provision, e.g. "Sec. 4 sets permit deadlines for federal-land energy leases".

Return ONLY minified JSON on one line, no prose, no code fences:
{"impacts":[{"state":"WY","tier":"named","reason":"...","quote":"..."},{"state":"ND","tier":"sector","reason":"..."}]}`

    const userPrompt = `Bill: ${bill.billType} ${bill.billNumber} — ${bill.shortTitle || bill.title}\n\n${description}`

    // Minified, exceptions only: 51 pretty-printed entries once overran the
    // token limit and came back cut off.
    const raw = await callClaude(userPrompt, systemPrompt, true, 12000)

    // Take the outermost object, ignoring any code fence or stray prose.
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('State impact reply had no JSON object')
    const parsed = JSON.parse(raw.slice(start, end + 1)) as {
      impacts?: Array<{ state?: string; tier?: string; reason?: string; quote?: string }>
    }

    // The model's tiers are only claims. Check each against something it can't
    // make up: a "named" quote must appear in the bill, and a "sector" state must
    // be high-exposure in the public data. A claim that fails becomes "none".
    const haystack = normalizeForQuote(`${sources.fullText ?? ''} ${plain(sources.officialSummary ?? '')}`)
    const exposed = new Set(
      exposure ? Object.entries(exposure).filter(([, v]) => v.score >= 0.5).map(([c]) => c) : [],
    )

    const out: Record<string, TieredImpact> = {}
    for (const code of ALL_STATE_CODES) {
      out[code] = { tier: 'none', score: TIER_SCORE.none, reason: 'No state-specific provision found' }
    }
    for (const item of parsed.impacts || []) {
      const code = String(item.state ?? '').toUpperCase().trim()
      if (!(code in out)) continue
      const reason = String(item.reason ?? '').slice(0, 120)
      const quote = String(item.quote ?? '').trim()
      const q = normalizeForQuote(quote)
      if (item.tier === 'named' && q.length >= 8 && haystack.includes(q)) {
        out[code] = { tier: 'named', score: TIER_SCORE.named, reason, quote: quote.slice(0, 240) }
      } else if ((item.tier === 'sector' || item.tier === 'named') && exposed.has(code)) {
        // A named claim whose quote didn't check out can still stand as sector exposure.
        out[code] = { tier: 'sector', score: TIER_SCORE.sector, reason }
      }
    }

    await prisma.bill.update({
      where: { id: billId },
      data: { stateImpacts: out as any, stateImpactsAt: new Date() },
    })

    return out
  }

  /**
   * Generate a short (2-paragraph) plain-English digest of what's happening
   * legislatively for citizens in a given state. Synthesizes top bills, top
   * policy areas, and recent rep activity into a nonpartisan paragraph.
   *
   * Pass pre-computed aggregates so the caller (the state-page API) controls
   * the query and we don't double-fetch.
   */
  static async generateStateDigest(input: {
    stateCode: string
    stateName: string
    topPolicyAreas: Array<{ area: string; count: number }>
    topBills: Array<{ title: string; shortTitle: string | null; status: string; policyArea: string | null }>
    repActivitySummary: string  // pre-formatted by the caller
  }): Promise<string> {
    const { stateCode, stateName, topPolicyAreas, topBills, repActivitySummary } = input

    const billsLine = topBills.length === 0
      ? 'No recent citizen-vote activity yet.'
      : topBills.slice(0, 5).map(b =>
          `  - ${b.shortTitle || b.title} (${b.policyArea || 'uncategorized'}, status: ${b.status})`
        ).join('\n')

    const areasLine = topPolicyAreas.length === 0
      ? 'No clear focus areas yet.'
      : topPolicyAreas.slice(0, 5).map(a => `  - ${a.area}: ${a.count} votes`).join('\n')

    const systemPrompt =
      'You are a nonpartisan civic education writer. Write a 2-paragraph plain-English ' +
      'digest of what citizens in a US state are paying attention to legislatively. ' +
      'Stay neutral — do not take sides, do not endorse positions, do not characterize ' +
      'one party as better than another. Focus on what bills, topics, and actions are ' +
      'drawing engagement. Reference specific bills/areas from the data provided when ' +
      'natural. Total length: 100-180 words. Respond with plain text, no markdown headers.'

    const userPrompt = `State: ${stateName} (${stateCode})

Top policy areas by citizen-vote count:
${areasLine}

Most-voted bills:
${billsLine}

Recent rep activity:
${repActivitySummary || '(none recorded)'}`

    return await callClaude(userPrompt, systemPrompt)
  }
}
