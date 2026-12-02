import prisma from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { POLICY_AREAS, isValidPolicyArea, type PolicyArea } from '@/lib/data/policy-areas'
import { getStateImpactsForPolicyArea, ALL_STATES as ALL_STATE_CODES } from '@/lib/data/state-impact-weights'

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
export const CLAUDE_MODEL = 'claude-haiku-4-5'

// Skip AI regen when an analysis is fresher than this AND the bill's status
// hasn't changed since (status change is what actually matters substantively).
const ANALYSIS_STALENESS_DAYS = 30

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
 */
async function callClaude(prompt: string, systemPrompt: string, cacheSystemPrompt = true, maxTokens = 3000): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY environment variable is not set')

  const body: any = {
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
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
    },
    body: JSON.stringify(body),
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

Base every statement on the official summary and bill text above, not on the title: titles are often promotional and can misdescribe the bill. Don't invent provisions, numbers or effects the text doesn't support.`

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
   *   - bill.status hasn't changed since last analysis
   * Status change is the substantive trigger — same bill in the same status
   * isn't worth re-analyzing.
   *
   * Pass `force: true` to bypass the freshness check.
   */
  static async analyzeAndSaveBill(billId: string, opts: { force?: boolean } = {}): Promise<void> {
    if (!opts.force) {
      const existing = await prisma.bill.findUnique({
        where: { id: billId },
        select: { aiAnalyzedAt: true, status: true, updatedAt: true },
      })
      if (existing?.aiAnalyzedAt) {
        const ageMs = Date.now() - new Date(existing.aiAnalyzedAt).getTime()
        const fresh = ageMs < ANALYSIS_STALENESS_DAYS * 24 * 3600 * 1000
        // Heuristic: if the bill row hasn't been touched since the analysis,
        // status definitely hasn't changed — skip outright.
        const statusUnchanged = new Date(existing.updatedAt).getTime() <= new Date(existing.aiAnalyzedAt).getTime()
        if (fresh && statusUnchanged) {
          console.log(`Skipping analysis for ${billId} — fresh + status unchanged`)
          return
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
        await prisma.bill.update({ where: { id: billId }, data: { aiSummary: null, aiAnalyzedAt: new Date() } })
        await prisma.proCon.deleteMany({ where: { billId, source: 'ai' } })
        await prisma.impact.deleteMany({ where: { billId } })
      }
      throw e
    }

    await prisma.bill.update({
      where: { id: billId },
      data: { aiSummary: analysis.summary, aiAnalyzedAt: new Date() },
    })

    // Clear old AI data
    await prisma.proCon.deleteMany({ where: { billId, source: 'ai' } })
    await prisma.impact.deleteMany({ where: { billId } })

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
      confidence: typeof impact.confidence === 'number' ? impact.confidence : null,
    }))

    await Promise.all([
      proConRows.length ? prisma.proCon.createMany({ data: proConRows }) : Promise.resolve(),
      impactRows.length ? prisma.impact.createMany({ data: impactRows }) : Promise.resolve(),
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
      await prisma.bill.update({ where: { id: billId }, data: { policyArea: cleaned } })
      return cleaned
    }

    await prisma.bill.update({ where: { id: billId }, data: { policyArea: raw } })
    return raw
  }

  /**
   * Generate per-state impact scores for a bill. Returns a map of
   * 2-letter state code → { score: 0-1, reason: short string }.
   *
   * Bands are defined once, in lib/data/state-impact-weights.ts, and the badge
   * threshold is STATE_IMPACT_HIGH (0.6) from that file:
   *   0.0–0.4   baseline / minimal direct exposure
   *   0.4–0.6   moderate exposure
   *   0.6–0.8   high exposure      ← badge and "affects my state" filter fire here
   *   0.8–1.0   sector- or geography-defining
   *
   * This docstring previously declared a DIFFERENT set of bands (0.7+ high,
   * 0.4–0.7 moderate) for the same scale, so the badge fired inside what this
   * file called "moderate". Do not restate the bands anywhere else.
   *
   * The result is an ESTIMATE, and the UI must say so. It is written from the
   * bill's own text and official summary (loadSources); with neither, there
   * is no map. Until Dec 2026 common policy areas skipped the model and used
   * the per-area table in state-impact-weights.ts outright, so every bill in
   * an area got the same map (every environmental bill: AK 85%, CA 85%…),
   * and the rest were scored from the title. That table now serves only as
   * background: which states have real exposure to a sector, for the model to
   * apply where the bill's provisions actually reach that sector.
   */
  static async analyzeStateImpact(billId: string): Promise<Record<string, { score: number; reason: string }>> {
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

    const description = [
      sources.officialSummary && `Official summary (Congressional Research Service):\n${cap(plain(sources.officialSummary), 6000)}`,
      sources.fullText && `Bill text:\n${cap(sources.fullText, 12000)}`,
      bill.policyArea && `Policy area: ${bill.policyArea}`,
      bill.subjects.length > 0 && `Subjects: ${bill.subjects.join(', ')}`,
      background && `Background — states with large existing exposure to this policy area, from USDA/EIA/BLM/Census/BLS data. Use a state's exposure ONLY where the bill's provisions actually reach that sector or place:\n${background}`,
    ].filter(Boolean).join('\n\n')

    const systemPrompt = `You are a nonpartisan policy analyst. Estimate how much each U.S. state would be materially affected by a federal bill, based ONLY on what the bill's text and official summary say it does. Consider where the activities, industries, lands, populations or facilities it names are concentrated. Do not infer political support, only material impact.

Rules:
- Score from the bill's provisions, not its title or policy area.
- If a provision names specific states, regions, facilities or sectors, those states score high; say which provision in the reason.
- If the bill applies the same way everywhere, most states stay at the 0.3 baseline. Don't spread high scores without a reason in the text.
- Each reason names the provision or fact that drives the score.

Return ONLY minified JSON on one line, no prose, no code fences. Schema:
{"impacts":[{"state":"WY","score":0.8,"reason":"Sec. 4 permit deadlines cover federal-land energy leases; ~48% federal land"}]}

List only states (and DC) whose score differs from the 0.3 baseline; every state you leave out is recorded as 0.3. Score is 0.0 to 1.0. Keep reasons under 90 characters.`

    const userPrompt = `Bill: ${bill.billType} ${bill.billNumber} — ${bill.shortTitle || bill.title}\n\n${description}`

    // 51 pretty-printed entries overran the default 3000 tokens and the JSON
    // came back cut off; the reply is now minified and lists only non-baseline
    // states, with headroom.
    const raw = await callClaude(userPrompt, systemPrompt, true, 6000)

    // Take the outermost object, ignoring any code fence or stray prose.
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('State impact reply had no JSON object')
    const parsed = JSON.parse(raw.slice(start, end + 1)) as { impacts?: Array<{ state: string; score: number; reason: string }> }

    // Every state starts at the baseline; the model lists only the exceptions.
    const out: Record<string, { score: number; reason: string }> = {}
    for (const code of ALL_STATE_CODES) {
      out[code] = { score: 0.3, reason: 'No provision specific to this state' }
    }
    for (const item of parsed.impacts || []) {
      const code = String(item.state ?? '').toUpperCase().trim()
      if (!(code in out)) continue
      const score = Math.max(0, Math.min(1, Number(item.score) || 0))
      out[code] = { score, reason: (item.reason || '').slice(0, 120) }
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
