import { describe, it, expect } from 'vitest'
import { committeesFromReferral } from '@/lib/utils/billStages'

// Phrasings taken from real Bill.latestActionText values.
describe('committeesFromReferral', () => {
  it.each([
    ['Referred to the House Committee on the Judiciary.', ['House Committee on the Judiciary']],
    ['Read twice and referred to the Committee on Finance.', ['Committee on Finance']],
    // Commas inside one committee's name don't split it.
    ['Read twice and referred to the Committee on Health, Education, Labor, and Pensions.', ['Committee on Health, Education, Labor, and Pensions']],
    ['Referred to the Subcommittee on Health.', ['Subcommittee on Health']],
    [
      'Referred to the Committee on Energy and Commerce, and in addition to the Committee on Ways and Means, for a period to be subsequently determined by the Speaker, in each case for consideration of such provisions as fall within the jurisdiction of the committee concerned.',
      ['Committee on Energy and Commerce', 'Committee on Ways and Means'],
    ],
    [
      'Referred to the Committee on Oversight and Government Reform, and in addition to the Committees on House Administration, and the Judiciary, for a period to be subsequently determined by the Speaker, in each case for consideration of such provisions as fall within the jurisdiction of the committee concerned.',
      ['Committee on Oversight and Government Reform', 'Committee on House Administration', 'Committee on the Judiciary'],
    ],
    [
      'Referred to the Committee on Energy and Commerce, and in addition to the Committees on Science, Space, and Technology, and Ways and Means, for a period to be subsequently determined by the Speaker.',
      ['Committee on Energy and Commerce', 'Committee on Science, Space, and Technology', 'Committee on Ways and Means'],
    ],
  ])('%s', (text, expected) => expect(committeesFromReferral(text)).toEqual(expected))

  it.each([
    'Subcommittee Hearings Held',
    'Forwarded by Subcommittee to Full Committee by Voice Vote.',
    '',
  ])('no committees: %s', text => expect(committeesFromReferral(text)).toEqual([]))

  it('handles null', () => expect(committeesFromReferral(null)).toEqual([]))
})
