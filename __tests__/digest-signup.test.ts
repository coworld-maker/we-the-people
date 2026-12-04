import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { normalizeEmail, resolveSignupPlace } from '@/lib/data/digestSignup'
import { delegationFrom, houseFor } from '@/lib/data/delegation'

// Fixtures are 119th-map districts; pin the date so they don't flip on Jan 3, 2027.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-04T12:00:00Z')) })
afterAll(() => { vi.useRealTimers() })

describe('normalizeEmail', () => {
  it('trims and lowercases', () => expect(normalizeEmail('  Jane.Doe@Example.COM ')).toBe('jane.doe@example.com'))
  it.each([[''], ['no-at.example.com'], ['a@b'], ['two@@x.com'], ['sp ace@x.com'], ['<x@y.com>'], [42], [null]])(
    'rejects %s', v => expect(normalizeEmail(v)).toBeNull())
})

describe('resolveSignupPlace', () => {
  it('single-district ZIP needs no pick', () =>
    expect(resolveSignupPlace('30303', undefined, undefined)).toEqual({ zip: '30303', state: 'GA', district: '5' }))
  it('accepts a district the ZIP spans', () =>
    expect(resolveSignupPlace('10001', 'NY', '12')).toEqual({ zip: '10001', state: 'NY', district: '12' }))
  it("rejects a district the ZIP doesn't span", () =>
    expect(resolveSignupPlace('10001', 'NY', '3')).toHaveProperty('error'))
  it('ambiguous single-state ZIP with no pick: senators only, never a guessed House member', () =>
    expect(resolveSignupPlace('10001', undefined, undefined)).toEqual({ zip: '10001', state: 'NY', district: null }))
  it('cross-state ZIP with no pick is refused', () =>
    expect(resolveSignupPlace('42223', undefined, undefined)).toHaveProperty('error'))
  it('cross-state ZIP with a state but no district: that state, senators only', () =>
    expect(resolveSignupPlace('42223', 'tn', undefined)).toEqual({ zip: '42223', state: 'TN', district: null }))
  it('bad ZIP', () => expect(resolveSignupPlace('3030', undefined, undefined)).toHaveProperty('error'))
})

describe('delegationFrom', () => {
  const roster = [
    { bioguideId: 'S000001', fullName: 'Sen A', party: 'D', chamber: 'Senate', district: null, state: 'Georgia' },
    { bioguideId: 'S000002', fullName: 'Sen B', party: 'R', chamber: 'Senate', district: null, state: 'Georgia' },
    { bioguideId: 'H000005', fullName: 'Rep Five', party: 'D', chamber: 'House', district: '05', state: 'Georgia' },
    { bioguideId: 'H000006', fullName: 'Rep Six', party: 'R', chamber: 'House', district: '6', state: 'Georgia' },
  ]
  it('two senators + the matching House member', () =>
    expect(delegationFrom(roster, '5').map(m => m.bioguideId)).toEqual(['S000001', 'S000002', 'H000005']))
  it('no district → senators only', () =>
    expect(delegationFrom(roster, null).map(m => m.chamber)).toEqual(['Senate', 'Senate']))
  it('houseFor tolerates leading zeros', () => expect(houseFor(roster, '06')?.bioguideId).toBe('H000006'))
})

describe('currentDistrict after a redistricting', async () => {
  const { currentDistrict } = await import('@/lib/data/digestSignup')
  it('unambiguous ZIP takes its district under the new map', () =>
    expect(currentDistrict('30303', 'GA', '5', 120)).toBe('5'))
  it('a stored pick the ZIP no longer spans falls back to senators only', () => {
    const r = currentDistrict('78701', 'TX', '99', 120)
    expect(r).toBeNull()
  })
  it('a stored pick still inside the ZIP is kept', () =>
    expect(currentDistrict('78701', 'TX', '37', 120)).toBe('37'))
})
