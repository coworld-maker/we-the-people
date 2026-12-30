import { describe, it, expect } from 'vitest'
import { senateVoteBillRef, senatorMatcher } from '@/lib/data/senateVoteRef'

describe('senatorMatcher', () => {
  const match = senatorMatcher([
    { bioguideId: 'G000359', firstName: 'Lindsey', lastName: 'Graham', state: 'SC' },
    { bioguideId: 'G000608', firstName: 'Darline', lastName: 'Graham', state: 'SC' },
    { bioguideId: 'L000570', firstName: 'Ben Ray', lastName: 'Luján', state: 'NM' },
  ])

  it('tells apart two senators from one state with the same last name', () => {
    expect(match({ lastName: 'Graham', state: 'SC', firstName: 'Lindsey' })).toBe('G000359')
    expect(match({ lastName: 'GRAHAM', state: 'SC', firstName: 'Darline' })).toBe('G000608')
    expect(match({ lastName: 'Graham', state: 'SC', firstName: 'Someone' })).toBeUndefined()
  })

  it('ignores accents and does not need the first name when there is one match', () => {
    expect(match({ lastName: 'Lujan', state: 'NM', firstName: 'Ben' })).toBe('L000570')
    expect(match({ lastName: 'Lujan', state: 'AZ', firstName: 'Ben' })).toBeUndefined()
  })
})

// Shapes copied from senate.gov roll-call XML (119th Congress, session 2).
const doc = (type: string, num: string, amendTo = '') =>
  `<roll_call_vote><congress>119</congress><question>Q</question><document>` +
  `<document_congress>119</document_congress><document_type>${type}</document_type>` +
  `<document_number>${num}</document_number></document><amendment>` +
  `<amendment_number>${amendTo ? 'S.Amdt. 6883' : ''}</amendment_number>` +
  `<amendment_to_document_number>${amendTo}</amendment_to_document_number></amendment></roll_call_vote>`

describe('senateVoteBillRef', () => {
  it('reads a bill vote directly (roll 270: passage of H.R. 2347)', () => {
    expect(senateVoteBillRef(doc('H.R.', '2347'))).toEqual({ billType: 'HR', billNumber: '2347' })
  })

  it('normalizes compound types (roll 269: H.Con.Res. 93)', () => {
    expect(senateVoteBillRef(doc('H.Con.Res.', '93'))).toEqual({ billType: 'HCONRES', billNumber: '93' })
    expect(senateVoteBillRef(doc('S.J.Res.', '12'))).toEqual({ billType: 'SJRES', billNumber: '12' })
  })

  it('attaches an amendment vote to the bill it amends (rolls 264, 267: S.Amdt. 6883 to H.R. 2347)', () => {
    expect(senateVoteBillRef(doc('S.Amdt.', '6883', 'H.R. 2347'))).toEqual({ billType: 'HR', billNumber: '2347' })
    expect(senateVoteBillRef(doc('S.Amdt.', '12', 'S. 1582'))).toEqual({ billType: 'S', billNumber: '1582' })
  })

  it('returns null for nominations and unknown documents', () => {
    expect(senateVoteBillRef(doc('PN', '1272-10'))).toBeNull()
    expect(senateVoteBillRef(doc('S.Amdt.', '6883', ''))).toBeNull()
    expect(senateVoteBillRef('<roll_call_vote></roll_call_vote>')).toBeNull()
  })
})
