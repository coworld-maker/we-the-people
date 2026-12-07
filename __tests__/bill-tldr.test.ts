import { describe, it, expect } from 'vitest'
import { billTldr } from '@/lib/data/billTldr'
import { pickLatestVotes } from '@/lib/data/repVotes'

describe('billTldr', () => {
  it('takes the first line after "TL;DR:"', () => {
    expect(billTldr('TL;DR: Stops making pennies and rounds cash payments to nearest five cents.\n\nTHE PROBLEM\n…'))
      .toBe('Stops making pennies and rounds cash payments to nearest five cents.')
  })
  it.each([
    [null], [undefined], [''],
    ['Legacy analysis without a TL;DR line.'],
    ['TL;DR: Too short'],
    ['TL;DR: ' + 'x'.repeat(241)],
  ])('null for %s', v => expect(billTldr(v as any)).toBeNull())
})

describe('pickLatestVotes tldr', () => {
  const base = {
    bioguideId: 'A000001', billId: 'b1', position: 'yea', votedAt: new Date('2026-12-01'),
    chamber: 'House', rollNumber: 1, congress: '119', session: 2, question: 'On Passage',
  }
  it('carries the one-liner when the caller selected aiSummary', () => {
    const [v] = pickLatestVotes(['A000001'], [{ ...base, bill: { congress: '119', billType: 'HR', billNumber: '1', title: 'T', shortTitle: null, aiSummary: 'TL;DR: Renames a national park in New York.\n…' } }])['A000001']
    expect(v.tldr).toBe('Renames a national park in New York.')
    expect(v.title).toBe('T')
  })
  it('null when it did not', () => {
    const [v] = pickLatestVotes(['A000001'], [{ ...base, bill: { congress: '119', billType: 'HR', billNumber: '1', title: 'T', shortTitle: null } }])['A000001']
    expect(v.tldr).toBeNull()
  })
})
