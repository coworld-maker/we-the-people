import { describe, it, expect } from 'vitest'
import { billSlug, billPath, parseBillSlug, billWhere } from '../lib/data/billSlug'

describe('billSlug', () => {
  it('is congress-type-number in lower case', () => {
    expect(billSlug({ congress: '119', billType: 'HR', billNumber: '5304' })).toBe('119-hr-5304')
    expect(billSlug({ congress: '119', billType: 'HCONRES', billNumber: '10' })).toBe('119-hconres-10')
    expect(billPath({ congress: '118', billType: 'S', billNumber: '1' })).toBe('/bills/118-s-1')
  })
})

describe('parseBillSlug', () => {
  it('round-trips every bill type', () => {
    for (const billType of ['HR', 'S', 'HRES', 'SRES', 'HJRES', 'SJRES', 'HCONRES', 'SCONRES']) {
      const key = { congress: '119', billType, billNumber: '42' }
      expect(parseBillSlug(billSlug(key))).toEqual(key)
    }
  })
  it('round-trips a bill type it has never seen', () => {
    const key = { congress: '120', billType: 'HNEWTYPE', billNumber: '7' }
    expect(parseBillSlug(billSlug(key))).toEqual(key)
  })
  it('accepts any capitalisation and strips leading zeros', () => {
    expect(parseBillSlug('119-HR-05304')).toEqual({ congress: '119', billType: 'HR', billNumber: '5304' })
  })
  it('rejects anything that is not a bill slug', () => {
    for (const s of ['cmmu0d8xf000104l7axc07c5l', '119-h4-1', 'hr-5304', '119-hr-', '119-hr-5304-extra', '']) {
      expect(parseBillSlug(s)).toBeNull()
    }
  })
})

describe('billWhere', () => {
  it('looks slugs up by the compound key and anything else by id', () => {
    expect(billWhere('119-hr-5304')).toEqual({ congress_billType_billNumber: { congress: '119', billType: 'HR', billNumber: '5304' } })
    expect(billWhere('cmmu0d8xf000104l7axc07c5l')).toEqual({ id: 'cmmu0d8xf000104l7axc07c5l' })
  })
})
