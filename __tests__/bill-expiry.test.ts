import { describe, it, expect } from 'vitest'
import { congressForDate, isExpired, displayStatusLabel } from '@/lib/bill-status'

const d = (iso: string) => new Date(`${iso}T12:00:00Z`)

describe('congressForDate', () => {
  it.each([
    ['2025-01-02', 118],
    ['2025-01-03', 119],
    ['2026-12-03', 119],
    ['2027-01-02', 119],
    ['2027-01-03', 120],
    ['2028-06-01', 120],
  ])('%s → %i', (iso, n) => expect(congressForDate(d(iso))).toBe(n))
})

describe('isExpired', () => {
  const now = d('2026-12-03')
  it('a 118th bill still "in committee" is expired now', () => expect(isExpired('118', 'introduced', now)).toBe(true))
  it('enacted and failed bills keep their status', () => {
    expect(isExpired('118', 'enacted', now)).toBe(false)
    expect(isExpired('118', 'failed', now)).toBe(false)
  })
  it('sitting-Congress bills are live', () => expect(isExpired('119', 'introduced', now)).toBe(false))
  it('119th bills expire on Jan 3, 2027', () => {
    expect(isExpired('119', 'passed_house', d('2027-01-02'))).toBe(false)
    expect(isExpired('119', 'passed_house', d('2027-01-03'))).toBe(true)
  })
  it('garbage congress is never expired', () => {
    expect(isExpired(null, 'introduced', now)).toBe(false)
    expect(isExpired('abc', 'introduced', now)).toBe(false)
  })
})

describe('displayStatusLabel', () => {
  it('labels dead bills Expired', () => {
    const r = displayStatusLabel('introduced', '118', d('2026-12-03'))
    expect(r).toMatchObject({ label: 'Expired', expired: true })
  })
  it('falls through to the normal label otherwise', () => {
    expect(displayStatusLabel('enacted', '118', d('2026-12-03')).expired).toBe(false)
  })
})
