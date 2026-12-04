import { describe, it, expect, vi } from 'vitest'
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }))
vi.mock('@/lib/prisma', () => ({ default: {}, prisma: {} }))
import { firstYearInChamber } from '@/lib/congressTerms'
import { congressStartYear } from '@/lib/data/newDelegation'

describe('firstYearInChamber', () => {
  it('earliest year in the current chamber', () => {
    const terms = { item: [
      { chamber: 'House of Representatives', startYear: 2019 },
      { chamber: 'House of Representatives', startYear: 2021 },
      { chamber: 'Senate', startYear: 2027 },
    ] }
    expect(firstYearInChamber(terms)).toBe(2027) // new to the Senate, though not to Congress
  })
  it('re-elected House member keeps their first year', () => {
    expect(firstYearInChamber({ item: [
      { chamber: 'House of Representatives', startYear: 2027 },
      { chamber: 'House of Representatives', startYear: 2015 },
    ] })).toBe(2015)
  })
  it('single term object (not array)', () =>
    expect(firstYearInChamber({ item: { chamber: 'Senate', startYear: 2025 } })).toBe(2025))
  it('no terms', () => expect(firstYearInChamber(undefined)).toBeNull())
})

describe('congressStartYear', () => {
  it.each([[119, 2025], [120, 2027], [1, 1789]])('%i → %i', (c, y) => expect(congressStartYear(c)).toBe(y))
})
