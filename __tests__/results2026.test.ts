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

import { senate2026OutcomeFor } from '@/lib/data/results2026'

describe('senate2026OutcomeFor', () => {
  it('matches winners and losers across name formats', () => {
    expect(senate2026OutcomeFor('Maine', 'Susan M. Collins')?.outcome).toBe('lost')
    expect(senate2026OutcomeFor('ME', 'Collins, Susan M.')?.outcome).toBe('lost')
    expect(senate2026OutcomeFor('Colorado', 'John W. Hickenlooper')?.outcome).toBe('won')
    expect(senate2026OutcomeFor('New Mexico', 'Ben Ray Lujan')?.outcome).toBe('won')
    expect(senate2026OutcomeFor('Mississippi', 'Cindy Hyde-Smith')?.outcome).toBe('lost')
  })

  it('returns null for a senator not in their state race, or a state with no race', () => {
    expect(senate2026OutcomeFor('Georgia', 'Raphael G. Warnock')).toBeNull()
    expect(senate2026OutcomeFor('Washington', 'Patty Murray')).toBeNull()
  })

  it('needs the first initial too, so a namesake in the same state does not match', () => {
    expect(senate2026OutcomeFor('South Carolina', 'Lindsey Graham')).toBeNull() // Darline Graham's race
    expect(senate2026OutcomeFor('South Carolina', 'Darline Graham')?.outcome).toBe('lost')
    expect(senate2026OutcomeFor('Idaho', 'James E. Risch')?.outcome).toBe('won') // listed as Jim Risch
    expect(senate2026OutcomeFor('Massachusetts', 'Edward J. Markey')?.outcome).toBe('won')
    expect(senate2026OutcomeFor('Ohio', 'Jon Husted')?.race.special).toBe(true)
  })
})

import { DELEGATIONS_2027, HOUSE_RESULTS_2026, SENATE_AFTER_2026 } from '@/lib/data/results2026'

describe('DELEGATIONS_2027', () => {
  const rows = Object.values(DELEGATIONS_2027)
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0)

  it('covers all 50 states', () => {
    expect(Object.keys(DELEGATIONS_2027)).toHaveLength(50)
  })

  it('House rows add up to the called totals, the pending seats and 435', () => {
    expect(sum(r => r.house.D)).toBe(HOUSE_RESULTS_2026.d)
    expect(sum(r => r.house.R)).toBe(HOUSE_RESULTS_2026.r)
    expect(sum(r => r.house.undecided)).toBe(3)
    expect(sum(r => r.house.D + r.house.R + r.house.undecided)).toBe(435)
  })

  it('Senate rows add up to the incoming Senate, two seats per state', () => {
    expect(sum(r => r.senate.D)).toBe(SENATE_AFTER_2026.d)
    expect(sum(r => r.senate.I)).toBe(SENATE_AFTER_2026.i)
    expect(sum(r => r.senate.R)).toBe(SENATE_AFTER_2026.r)
    for (const r of rows) expect(r.senate.D + r.senate.R + r.senate.I).toBe(2)
  })

  it('every Senate winner fits their state row', () => {
    for (const race of SENATE_RESULTS_2026) {
      const s = DELEGATIONS_2027[race.state].senate
      expect(s[race.party as 'D' | 'R' | 'I']).toBeGreaterThan(0)
    }
  })
})
