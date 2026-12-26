/**
 * Every call to an outside service must give up eventually, or one stuck
 * service holds the request open until Vercel kills it.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const ROOT = path.resolve(__dirname, '..')

/** The text of each fetch(...) call in `src`, brackets matched. */
function fetchCalls(src: string): string[] {
  const out: string[] = []
  for (const m of src.matchAll(/(?<![\w.])fetch\(/g)) {
    let depth = 0
    let i = m.index + 'fetch'.length
    do {
      if (src[i] === '(') depth++
      if (src[i] === ')') depth--
      i++
    } while (depth > 0 && i < src.length)
    out.push(src.slice(m.index, i))
  }
  return out
}

// Runs in the browser and calls our own site.
const SKIP = new Set(['lib/track.ts'])

describe('outside calls', () => {
  it('all have a time limit', () => {
    const files = execFileSync('git', ['ls-files', 'lib', 'app/api'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter(f => /\.tsx?$/.test(f) && !SKIP.has(f))
    let seen = 0
    const without: string[] = []
    for (const f of files) {
      for (const call of fetchCalls(readFileSync(path.join(ROOT, f), 'utf8'))) {
        seen++
        if (!call.includes('AbortSignal.timeout(')) without.push(`${f}: ${call.slice(0, 80)}`)
      }
    }
    expect(seen).toBeGreaterThan(20) // the search itself still works
    expect(without).toEqual([])
  })
})

describe('a stuck service', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  /** Never answers; fails only when its signal does, like the real fetch. */
  const stuck = (_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
  })
  /** Makes every time limit 10 ms, and records what was asked for. */
  const shorten = () => {
    const real = AbortSignal.timeout.bind(AbortSignal)
    return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(10))
  }

  it('makes an email count as not sent', async () => {
    vi.stubEnv('RESEND_API_KEY', 'test')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const limit = shorten()
    vi.stubGlobal('fetch', stuck)
    const { sendEmail } = await import('../lib/email')
    expect(await sendEmail({ to: 'a@example.com', subject: 's', html: 'h' })).toBe(false)
    expect(limit).toHaveBeenCalledWith(30_000)
  })

  it('makes an AI call fail before the 60 s cut-off', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test')
    const limit = shorten()
    vi.stubGlobal('fetch', stuck)
    const { callClaude } = await import('../lib/services/aiService')
    await expect(callClaude('p', 's')).rejects.toThrow(/timeout/i)
    await expect(callClaude('p', 's', true, 2000, 12_000)).rejects.toThrow(/timeout/i)
    expect(limit.mock.calls).toEqual([[50_000], [12_000]])
  })
})
