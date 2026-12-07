import { describe, it, expect } from 'vitest'
import { plainAction, committeeShort } from '@/lib/utils/latestAction'
import { foldAppointments, isAppointment } from '@/lib/data/appointments'

// Phrasings are real Bill.latestActionText values from the 119th Congress.
describe('plainAction', () => {
  it.each([
    ['Referred to the House Committee on Financial Services.', 'Waiting in the House Financial Services Committee.'],
    ['Referred to the House Committee on the Judiciary.', 'Waiting in the House Judiciary Committee.'],
    ['Read twice and referred to the Committee on Finance.', 'Waiting in the Senate Finance Committee.'],
    ['Read twice and referred to the Committee on Health, Education, Labor, and Pensions.', 'Waiting in the Senate Health, Education, Labor, and Pensions Committee.'],
    ['Received in the Senate and Read twice and referred to the Committee on the Judiciary.', 'Passed the House; waiting in the Senate Judiciary Committee.'],
    ['Referred to the Committee on Energy and Commerce, and in addition to the Committee on Ways and Means, for a period to be subsequently determined by the Speaker, in each case for consideration of such provisions as fall within the jurisdiction of the committee concerned.',
      'Waiting in 2 House committees: Energy and Commerce and Ways and Means.'],
    ['Referred to the Committee on Oversight and Government Reform, and in addition to the Committees on House Administration, and the Judiciary, for a period to be subsequently determined by the Speaker.',
      'Waiting in 3 House committees: Oversight and Government Reform, House Administration and Judiciary.'],
    ['Referred to the House Committee on House Administration.', 'Waiting in the House Administration Committee.'],
    ['Referred to the Subcommittee on Health.', 'Waiting in the Subcommittee on Health.'],
    ['Placed on Senate Legislative Calendar under General Orders. Calendar No. 312.', 'On the Senate calendar, waiting for a floor vote.'],
    ['Placed on the Union Calendar, Calendar No. 401.', 'On the House calendar, waiting for a floor vote.'],
    ['Became Public Law No: 119-42.', 'Signed into law (Public Law 119-42).'],
    ['Ordered to be Reported by the Yeas and Nays: 30 - 21.', 'Approved in committee (30–21), to go to the full chamber.'],
    ['Received in the Senate.', 'Passed the House; now in the Senate.'],
    ['Held at the desk.', 'Held at the desk, so it can go to a floor vote without a committee.'],
    ['Submitted in the Senate, considered, and agreed to without amendment and with a preamble by Unanimous Consent.', 'Adopted by the Senate.'],
    ['Subcommittee Hearings Held', 'A subcommittee held a hearing on it.'],
    ["Committee on Veterans' Affairs. Hearings held.", 'A committee held a hearing on it.'],
    ["Committee on Veterans' Affairs. Ordered to be reported with an amendment in the nature of a substitute favorably.", 'Approved in committee, to go to the full chamber.'],
    ['Read twice and referred to the Select Committee on Intelligence.', 'Waiting in the Senate Intelligence Committee.'],
    ['Referred to the House Permanent Select Committee on Intelligence.', 'Waiting in the House Intelligence Committee.'],
    ['Presented to President.', 'Passed Congress; sent to the President to sign or veto.'],
  ])('%s', (text, expected) => expect(plainAction(text)).toBe(expected))

  it.each([
    null, '', 'Motion to reconsider laid on the table Agreed to without objection.',
    'Forwarded by Subcommittee to Full Committee by Voice Vote.',
    'On passage Passed by the Yeas and Nays: 250 - 170.',
  ])('null (show official text): %s', t => expect(plainAction(t)).toBeNull())
})

describe('foldAppointments', () => {
  const b = (id: string, title: string) => ({ id, title })
  const regent = (id: string) => b(id, `Providing for the appointment of Person ${id} as a citizen regent of the Board of Regents of the Smithsonian Institution.`)
  it('folds appointments into one item at the first one\'s place', () => {
    const items = foldAppointments([b('1', 'To amend the Clayton Act'), regent('2'), b('3', 'Stop Insider Trading Act'), regent('4'),
      b('5', 'Providing for the reappointment of X as a citizen Regent of the Board of Regents of the Smithsonian Institution.')])
    expect(items.map(i => i.kind)).toEqual(['bill', 'appointments', 'bill'])
    const g = items[1] as Extract<typeof items[number], { kind: 'appointments' }>
    expect(g.label).toBe('Smithsonian Board of Regents appointments')
    expect(g.bills.map(x => x.id)).toEqual(['2', '4', '5'])
  })
  it('leaves a single appointment as a plain row', () => {
    expect(foldAppointments([b('1', 'A'), regent('2')]).map(i => i.kind)).toEqual(['bill', 'bill'])
  })
  it('only matches the title opening', () => {
    expect(isAppointment('To require the appointment of an inspector general')).toBe(false)
  })
})

describe('committeeShort', () => {
  it.each([
    ['Referred to the House Committee on the Judiciary.', 'House Judiciary'],
    ['Read twice and referred to the Committee on Finance.', 'Senate Finance'],
    ['Referred to the House Committee on House Administration.', 'House Administration'],
    ['Referred to the Subcommittee on Health.', 'Subcommittee on Health'],
    ['Referred to the Committee on Energy and Commerce, and in addition to the Committee on Ways and Means, for a period to be subsequently determined by the Speaker.', '2 House committees'],
  ])('%s', (t, expected) => expect(committeeShort(t)).toBe(expected))
  it.each([null, 'Placed on the Union Calendar, Calendar No. 401.', 'Became Public Law No: 119-42.'])('null: %s', t => expect(committeeShort(t)).toBeNull())
})
