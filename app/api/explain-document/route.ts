import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { unstable_cache } from 'next/cache'
import { FOUNDING_DOCUMENTS } from '@/lib/data/founding-documents'
import { RateLimiter, clientIp } from '@/lib/rate-limit'

// Explains passages of the founding documents, for everyone, signed in or not.
// The client names a document and section; the text sent to Claude is the
// site's own copy of that section, and a highlighted passage must appear in
// it. So the endpoint can't be used as a free general-purpose model: the most
// it can ever explain is the founding documents.
//  - Whole sections: one explanation per section, cached and shared by all
//    visitors (about two dozen sections in all).
//  - Highlighted passages: cached by passage too, and rate-limited per
//    account or, signed out, per visitor.
const MAX_SELECTION = 1000
const perUser = new RateLimiter(20, 3_600_000)
const perVisitor = new RateLimiter(10, 3_600_000)
const allSignedOut = new RateLimiter(60, 3_600_000)

const SYSTEM_PROMPT = `You are a constitutional scholar and educator helping everyday Americans understand the founding documents of the United States. Your goal is to make complex 18th-century legal language accessible and interesting.

Guidelines:
- Use clear, modern language that a high school student could understand
- Explain historical context — why was this written this way?
- Note any landmark Supreme Court cases or modern implications when relevant
- Be balanced and nonpartisan in your analysis
- Keep explanations concise but thorough (2-4 short paragraphs)
- Use concrete examples to illustrate abstract principles
- If there are ongoing debates about interpretation, briefly acknowledge both perspectives`

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

async function askClaude(userPrompt: string): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY || '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 800,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  })
  if (!res.ok) {
    // Throwing (rather than returning a message) keeps failures out of the cache.
    throw new Error(`Anthropic API ${res.status}: ${await res.text()}`)
  }
  const data = await res.json()
  const text = data.content
    ?.filter((block: { type: string }) => block.type === 'text')
    .map((block: { text: string }) => block.text)
    .join('\n')
  if (!text) throw new Error('Empty explanation')
  return text
}

// Cached across requests and instances; arguments are part of the cache key.
const explainSection = unstable_cache(
  async (documentTitle: string, sectionTitle: string, text: string) =>
    askClaude(`Provide an analysis of this section from the ${documentTitle}:

Section: ${sectionTitle}

Text: "${text}"

Provide:
1. A brief overview of what this section establishes
2. The historical context — what problem were the founders trying to solve?
3. Key phrases or concepts that are especially important
4. How this section remains relevant today`),
  ['explain-document-section-v1'],
  { revalidate: false },
)

const explainPassage = unstable_cache(
  async (documentTitle: string, sectionTitle: string, passage: string) =>
    askClaude(`A user is reading the ${documentTitle}, specifically the section titled "${sectionTitle}". They highlighted this particular passage and want to understand it better:

"${passage}"

Explain what this passage means in plain English. Include:
1. What it literally says in modern language
2. Why the founders included this specific language
3. How this has been applied or interpreted in practice`),
  ['explain-document-passage-v1'],
  { revalidate: false },
)

export async function POST(request: NextRequest) {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json({ error: 'Explanations are unavailable right now.' }, { status: 503 })
    }

    const body = await request.json().catch(() => ({}))
    const doc = FOUNDING_DOCUMENTS.find(d => d.id === body.documentId)
    const section = doc?.sections.find(s => s.id === body.sectionId)
    if (!doc || !section) {
      return NextResponse.json({ error: 'Unknown document section' }, { status: 400 })
    }

    if (body.isSelection !== true) {
      const explanation = await explainSection(doc.title, section.title, section.text)
      return NextResponse.json({ explanation })
    }

    const passage = squash(typeof body.text === 'string' ? body.text : '')
    if (passage.length < 5 || passage.length > MAX_SELECTION || !squash(section.text).includes(passage)) {
      return NextResponse.json({ error: 'Highlight a passage from this section to explain it.' }, { status: 400 })
    }

    const { userId } = await auth()
    const allowed = userId
      ? perUser.take(userId)
      : perVisitor.take(clientIp(request.headers)) && allSignedOut.take('all')
    if (!allowed) {
      return NextResponse.json({ error: 'You have reached the hourly limit for explanations. Try again later.' }, { status: 429 })
    }

    const explanation = await explainPassage(doc.title, section.title, passage)
    return NextResponse.json({ explanation })
  } catch (error) {
    console.error('Document explanation error:', error)
    return NextResponse.json({ error: 'Failed to generate explanation' }, { status: 500 })
  }
}
