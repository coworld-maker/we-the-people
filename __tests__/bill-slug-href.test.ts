import { describe, it, expect } from 'vitest'
import { billHref } from '@/lib/data/billSlug'
import { pickLatestVotes } from '@/lib/data/repVotes'

describe('billHref', () => {
  it('uses the readable slug when the key fields are loaded', () =>
    expect(billHref({ id: 'ckabc', congress: '119', billType: 'HJRES', billNumber: '210' })).toBe('/bills/119-hjres-210'))
  it('falls back to the id (the bill page redirects it)', () =>
    expect(billHref({ id: 'ckabc', congress: null, billType: 'HR', billNumber: '1' })).toBe('/bills/ckabc'))
})

describe('rep vote links', () => {
  it('carry the slug', () => {
    const out = pickLatestVotes(['A000001'], [{
      bioguideId: 'A000001', billId: 'ck1', position: 'yea', votedAt: new Date('2026-12-01'), chamber: 'House',
      rollNumber: 5, congress: '119', session: 2, question: 'On Passage',
      bill: { congress: '119', billType: 'HR', billNumber: '5267', title: 'American Franchise Act', shortTitle: null },
    }])
    expect(out.A000001[0].href).toBe('/bills/119-hr-5267')
  })
})
