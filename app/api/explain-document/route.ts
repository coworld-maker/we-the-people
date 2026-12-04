import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'

// Explains passages of the founding documents. Every field went into the
// prompt unbounded, so any signed-in account could use this as a free
// general-purpose model on the site's key. Inputs are now capped and each
// account gets a small hourly budget.
const MAX_TEXT = 2000
const MAX_TITLE = 200
const PER_HOUR = 20
// Per server instance — not a hard global limit, but it stops a single
// session from looping the endpoint.
const recent = new Map<string, number[]>()

function overLimit(userId: string): boolean {
  const now = Date.now()
  const hits = (recent.get(userId) ?? []).filter(t => now - t < 3_600_000)
  if (hits.length >= PER_HOUR) { recent.set(userId, hits); return true }
  hits.push(now)
  recent.set(userId, hits)
  return false
}

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v : '').slice(0, n)

export async function POST(request: NextRequest) {
  try {
    const { userId } = await auth()
    if (!userId) return NextResponse.json({ error: 'Sign in to use explanations.' }, { status: 401 })
    if (overLimit(userId)) {
      return NextResponse.json({ error: 'You have reached the hourly limit. Try again later.' }, { status: 429 })
    }

    const body = await request.json()
    const text = clip(body.text, MAX_TEXT)
    const sectionTitle = clip(body.sectionTitle, MAX_TITLE)
    const documentTitle = clip(body.documentTitle, MAX_TITLE)
    const isSelection = body.isSelection === true

    if (text.length < 5) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 })
    }

    const systemPrompt = `You are a constitutional scholar and educator helping everyday Americans understand the founding documents of the United States. Your goal is to make complex 18th-century legal language accessible and interesting.

Guidelines:
- Use clear, modern language that a high school student could understand
- Explain historical context — why was this written this way?
- Note any landmark Supreme Court cases or modern implications when relevant
- Be balanced and nonpartisan in your analysis
- Keep explanations concise but thorough (2-4 short paragraphs)
- Use concrete examples to illustrate abstract principles
- If there are ongoing debates about interpretation, briefly acknowledge both perspectives`

    let userPrompt: string

    if (isSelection) {
      userPrompt = `A user is reading the ${documentTitle}, specifically the section titled "${sectionTitle}". They highlighted this particular passage and want to understand it better:

"${text}"

Explain what this passage means in plain English. Include:
1. What it literally says in modern language
2. Why the founders included this specific language
3. How this has been applied or interpreted in practice`
    } else {
      userPrompt = `Provide an analysis of this section from the ${documentTitle}:

Section: ${sectionTitle}

Text: "${text}"

Provide:
1. A brief overview of what this section establishes
2. The historical context — what problem were the founders trying to solve?
3. Key phrases or concepts that are especially important
4. How this section remains relevant today`
    }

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
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    })

    if (!res.ok) {
      const err = await res.text()
      console.error('Anthropic API error:', err)
      return NextResponse.json({ error: 'Failed to generate explanation' }, { status: 500 })
    }

    const data = await res.json()

    const explanation = data.content
      ?.filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text)
      .join('\n') || 'Unable to generate explanation.'

    return NextResponse.json({ explanation })
  } catch (error) {
    console.error('Document explanation error:', error)
    return NextResponse.json(
      { error: 'Failed to generate explanation' },
      { status: 500 }
    )
  }
}
