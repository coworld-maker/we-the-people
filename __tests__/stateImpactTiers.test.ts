import { describe, it, expect } from 'vitest'
import {
  tierOf, getStateImpact, impactBadgeLabel, normalizeForQuote, TIER_SCORE, STATE_IMPACT_HIGH, ALL_STATES,
} from '@/lib/data/state-impact-weights'

describe('state impact tiers', () => {
  it('tier scores line up with the shared threshold the DB filters use', () => {
    expect(TIER_SCORE.named).toBeGreaterThanOrEqual(STATE_IMPACT_HIGH)
    expect(TIER_SCORE.sector).toBeGreaterThanOrEqual(STATE_IMPACT_HIGH)
    expect(TIER_SCORE.none).toBeLessThan(STATE_IMPACT_HIGH)
  })

  it('reads a stored tier, and falls back to the score for older maps', () => {
    expect(tierOf({ tier: 'named', score: 0.3 })).toBe('named')
    expect(tierOf({ score: 0.95 })).toBe('named')
    expect(tierOf({ score: 0.65 })).toBe('sector')
    expect(tierOf({ score: 0.3 })).toBe('none')
    expect(tierOf({ tier: 'bogus', score: 0.1 })).toBe('none')
    expect(tierOf(null)).toBe('none')
  })

  it('getStateImpact: none is not notable, and a missing map is null (never looked)', () => {
    const map = {
      WY: { tier: 'named', score: 0.9, reason: 'Sec. 3 names Wyoming' },
      OH: { tier: 'none', score: 0.3, reason: 'No state-specific provision found' },
    }
    expect(getStateImpact(map, 'WY')).toMatchObject({ tier: 'named', notable: true })
    expect(getStateImpact(map, 'OH')).toMatchObject({ tier: 'none', notable: false })
    expect(getStateImpact(null, 'WY')).toBeNull()
    expect(getStateImpact(map, null)).toBeNull()
  })

  it('only a named state gets a flat badge claim', () => {
    expect(impactBadgeLabel('named', 'GA')).toBe('Names GA')
    expect(impactBadgeLabel('sector', 'GA')).toBe('May affect GA')
    expect(impactBadgeLabel('none', 'GA')).toBeNull()
  })

  it('quote check ignores case, spacing and punctuation but not words', () => {
    const bill = normalizeForQuote('SEC. 4. The Secretary shall, within the State of\n  Wyoming, issue permits.')
    expect(bill.includes(normalizeForQuote('within the state of Wyoming'))).toBe(true)
    expect(bill.includes(normalizeForQuote('within the state of Montana'))).toBe(false)
  })

  it('covers 50 states plus DC', () => {
    expect(new Set(ALL_STATES).size).toBe(51)
    expect(ALL_STATES).toContain('DC')
  })
})

import { stateMentions } from '@/lib/data/state-impact-weights'

describe('stateMentions', () => {
  it('finds states named anywhere, without counting West Virginia as Virginia', () => {
    const filler = 'x '.repeat(50000)
    const found = stateMentions(`${filler} lands in the State of Alaska ${filler} West Virginia mines ${filler}`)
    expect(found.map(f => f.code).sort()).toEqual(['AK', 'WV'])
    expect(found[0].passage).toContain('Alaska')
  })

  it('does not match Kansas inside Arkansas', () => {
    expect(stateMentions('rice farms in Arkansas').map(f => f.code)).toEqual(['AR'])
  })
})
