import { describe, it, expect } from 'vitest'
import {
  SENATE_RESULTS_2026, SENATE_AFTER_2026, GOV_WINNERS_2026, HOUSE_RESULTS_2026,
} from '@/lib/data/results2026'
import { KEY_GOV_RACES_2026 } from '@/lib/data/governorRaces'
import { senateRatingsFor } from '@/lib/data/forecasts'

describe('2026 Senate results', () => {
  it('has all 35 races, one per state', () => {
    expect(SENATE_RESULTS_2026).toHaveLength(35)
    expect(new Set(SENATE_RESULTS_2026.map(r => r.state)).size).toBe(35)
  })

  it('has exactly the two Class 3 specials', () => {
    expect(SENATE_RESULTS_2026.filter(r => r.special).map(r => r.state).sort()).toEqual(['FL', 'OH'])
  })

  it('adds up to the new Senate', () => {
    // Seats not up in 2026: 32 D, 2 I, 31 R.
    const won = (p: string) => SENATE_RESULTS_2026.filter(r => r.party === p).length
    expect(32 + won('D')).toBe(SENATE_AFTER_2026.d)
    expect(2 + won('I')).toBe(SENATE_AFTER_2026.i)
    expect(31 + won('R')).toBe(SENATE_AFTER_2026.r)
    expect(SENATE_AFTER_2026.d + SENATE_AFTER_2026.i + SENATE_AFTER_2026.r).toBe(100)
  })

  it('never lists a winner and opponent from the same party', () => {
    for (const r of SENATE_RESULTS_2026) expect(r.opponentParty).not.toBe(r.party)
  })

  it('has a pre-election rating for every race', () => {
    for (const r of SENATE_RESULTS_2026) expect(senateRatingsFor(r.state), r.state).toBeTruthy()
  })
})

describe('2026 key governor results', () => {
  it('names a winner for every key race, and the winner was on the ballot', () => {
    for (const race of KEY_GOV_RACES_2026) {
      const winner = GOV_WINNERS_2026[race.state]
      expect(winner, race.state).toBeTruthy()
      expect(race.candidates.map(c => c.name), race.state).toContain(winner)
    }
    expect(Object.keys(GOV_WINNERS_2026).sort()).toEqual(KEY_GOV_RACES_2026.map(r => r.state).sort())
  })
})

describe('2026 House results', () => {
  it('never claims more than 435 seats', () => {
    expect(HOUSE_RESULTS_2026.d + HOUSE_RESULTS_2026.r).toBeLessThanOrEqual(435)
  })
})
