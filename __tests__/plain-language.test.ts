import { describe, it, expect } from 'vitest'
import { parseCra, plainTitle, plainReference, plainAction, plainRole, billKind, firstSentence, ordinal } from '@/lib/digest/plainLanguage'

const T210 = 'Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to "California State Nonroad Engine Pollution Control Standards; Ocean-Going Vessels At-Berth; Notice of Decision".'
const T213 = 'Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule issued by the Environmental Protection Agency relating to the "California State Nonroad Engine Pollution Control Standards; Commercial Harbor Craft Regulations; Notice of Decision".'

describe('CRA resolutions', () => {
  it('parses agency and rule (submitted / issued / "the")', () => {
    expect(parseCra(T210)).toEqual({ agency: 'EPA', rule: 'California State Nonroad Engine Pollution Control Standards; Ocean-Going Vessels At-Berth' })
    expect(parseCra(T213)?.rule).toBe('California State Nonroad Engine Pollution Control Standards; Commercial Harbor Craft Regulations')
  })
  it('plain title', () => expect(plainTitle(T210)).toBe('Cancel an EPA rule: California State Nonroad Engine Pollution Control Standards; Ocean-Going Vessels At-Berth'))
  it('unknown agency stays spelled out', () =>
    expect(plainTitle('Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the National Park Service relating to "Alaska; Hunting".'))
      .toBe('Cancel a National Park Service rule: Alaska; Hunting'))
  it('non-CRA titles pass through (short title preferred)', () =>
    expect(plainTitle('To amend title 18…', 'American Franchise Act')).toBe('American Franchise Act'))
})

describe('plainReference', () => {
  it('CRA', () => expect(plainReference(T210, null, 'HJRES')).toBe('cancelling an EPA rule on California State Nonroad Engine Pollution Control Standards; Ocean-Going Vessels At-Berth'))
  it('named act', () => expect(plainReference('x', 'American Franchise Act', 'HR')).toBe('the American Franchise Act'))
  it('"To provide …" title', () => expect(plainReference('To provide for the transfer of land.', null, 'HR')).toBe('a bill to provide for the transfer of land'))
})

describe('dictionary', () => {
  it.each([
    ['On Passage', 'to pass it'],
    ['On the Joint Resolution', 'to pass it'],
    ['On Motion to Suspend the Rules and Pass, as Amended', 'to pass it'],
    ['On Motion to Concur in the Senate Amendment', "to accept the Senate's changes"],
    ['On Overriding the Veto', 'to override the veto'],
  ])('%s → %s', (q, out) => expect(plainAction(q)).toBe(out))
  it('roles', () => {
    expect(plainRole('Senate', 'D', 'Georgia', null)).toBe('U.S. Senate · Democrat')
    expect(plainRole('House', 'R', 'Georgia', '3')).toBe("U.S. House · Georgia's 3rd District · Republican")
    expect(plainRole('House', 'R', 'Wyoming', '0')).toBe('U.S. House · Wyoming (whole state) · Republican')
  })
  it('ordinals', () => expect([1, 2, 3, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '11th', '12th', '13th', '21st', '22nd']))
  it('kinds', () => expect(['HR', 'S', 'HJRES', 'SRES'].map(billKind)).toEqual(['bill', 'bill', 'resolution', 'resolution']))
  it('first CRS sentence', () =>
    expect(firstSentence('This joint resolution revokes the partial authorization granted to CARB. Among other elements, …')).toBe('This joint resolution revokes the partial authorization granted to CARB.'))
})

describe('sentence splitting ignores abbreviations', () => {
  it('e.g. inside parentheses', async () => {
    const { firstSentence } = await import('@/lib/digest/plainLanguage')
    expect(firstSentence('Franchisors are joint employers only with control (e.g., directly hiring or firing employees). The FLSA sets wages.', 400))
      .toBe('Franchisors are joint employers only with control (e.g., directly hiring or firing employees).')
  })
  it('U.S. is not a sentence end', async () => {
    const { sentences } = await import('@/lib/digest/plainLanguage')
    expect(sentences('It amends the U.S. Code. Then more').whole).toEqual(['It amends the U.S. Code.'])
  })
})
