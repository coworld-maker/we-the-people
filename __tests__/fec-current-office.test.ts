import { describe, it, expect } from 'vitest'
import { currentOfficeFecIds, orderCommitteesNewestFirst } from '../lib/api/fec'

// Real ids from congress-legislators: oldest first.
const BLUNT_ROCHESTER = ['H6DE00206', 'S4DE00060'] // House 2017–2025, Senate since 2025
const SANDERS = ['H8VT01016', 'S4VT00033']

describe('currentOfficeFecIds', () => {
  it("picks the Senate id for a senator who served in the House", () => {
    expect(currentOfficeFecIds(BLUNT_ROCHESTER, 'Senate')).toEqual(['S4DE00060'])
    expect(currentOfficeFecIds(SANDERS, 'senate')).toEqual(['S4VT00033'])
  })

  it('picks the House id for a representative who ran for Senate', () => {
    expect(currentOfficeFecIds(['H2MA09072', 'S0MA00083'], 'House')).toEqual(['H2MA09072'])
  })

  it('keeps every House id when a member has several', () => {
    expect(currentOfficeFecIds(['H8CA39174', 'H4CA31170'], 'House')).toEqual(['H8CA39174', 'H4CA31170'])
  })

  it('falls back to all ids when none match or the chamber is unknown', () => {
    expect(currentOfficeFecIds(['S6VA00093', 'P80003023'], 'House')).toEqual(['S6VA00093', 'P80003023'])
    expect(currentOfficeFecIds(BLUNT_ROCHESTER, '')).toEqual(BLUNT_ROCHESTER)
    expect(currentOfficeFecIds(BLUNT_ROCHESTER, null)).toEqual(BLUNT_ROCHESTER)
  })
})

describe('orderCommitteesNewestFirst', () => {
  it('puts the most recent cycle first and drops duplicates', () => {
    expect(orderCommitteesNewestFirst([
      { committeeId: 'C00305425', name: 'old', cycle: 2006 },
      { committeeId: 'C00411330', name: 'current', cycle: 2026 },
      { committeeId: 'C00411330', name: 'current', cycle: 2026 },
    ])).toEqual(['C00411330', 'C00305425'])
  })

  it('returns an empty list for no committees', () => {
    expect(orderCommitteesNewestFirst([])).toEqual([])
  })
})
