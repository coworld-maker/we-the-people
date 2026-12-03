import { describe, it, expect } from 'vitest'
import { latestTerm, termHasEnded } from '@/lib/congressTerms'

// Shapes as Congress.gov returns them, out of order on purpose.
const hern = { item: [
  { chamber: 'Senate', startYear: 2026, endYear: null },
  { chamber: 'House of Representatives', startYear: 2025, endYear: 2026 },
  { chamber: 'House of Representatives', startYear: 2018, endYear: 2019 },
] }
const armstrong = { item: [{ chamber: 'Senate', startYear: 2026, endYear: 2026 }] }

describe('congress terms', () => {
  it('picks the latest term by start year, not list order', () => {
    expect(latestTerm(hern)).toMatchObject({ chamber: 'Senate', startYear: 2026 })
    expect(latestTerm({ item: { chamber: 'Senate', startYear: 2025 } })).toMatchObject({ startYear: 2025 })
    expect(latestTerm(undefined)).toBeUndefined()
  })

  it('an open term is current; a closed one ends on Jan 3 of its end year', () => {
    const dec2026 = new Date('2026-12-02T12:00:00Z')
    expect(termHasEnded(hern, dec2026)).toBe(false)
    expect(termHasEnded(armstrong, dec2026)).toBe(true)
    const departing = { item: [{ chamber: 'House of Representatives', startYear: 2025, endYear: 2027 }] }
    expect(termHasEnded(departing, dec2026)).toBe(false)
    expect(termHasEnded(departing, new Date('2027-01-03T12:00:00Z'))).toBe(true)
  })
})
