import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/prisma', () => ({ default: {} }))
import { explainFrom, aiTldr } from '@/lib/digest/weeklyData'

describe('explainFrom', () => {
  const crs = '<p>This bill creates a grant program for rural water systems and sets reporting rules.</p>'
  const ai = 'TL;DR: Creates a government task force to study payment scams.\n\nProblem: ...'
  it('prefers the official CRS sentence', () =>
    expect(explainFrom(crs, ai)).toEqual({ text: 'This bill creates a grant program for rural water systems and sets reporting rules.', ai: false }))
  it('falls back to the AI TL;DR, flagged', () =>
    expect(explainFrom(null, ai)).toEqual({ text: 'Creates a government task force to study payment scams.', ai: true }))
  it('ignores legacy-format AI text with no TL;DR line', () =>
    expect(explainFrom(null, 'This bill would do several things across agencies.')).toBeNull())
  it('nothing → null', () => expect(explainFrom(null, null)).toBeNull())
  it('rejects absurd TL;DR lengths', () => expect(aiTldr('TL;DR: ok')).toBeNull())
})
