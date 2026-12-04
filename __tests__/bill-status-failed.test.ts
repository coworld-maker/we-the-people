import { describe, it, expect } from 'vitest'
import { isFailedAction, normalizeBillStatus, maxStatus, statusFromHistory, statusesForStage, billStatusLabel } from '@/lib/bill-status'

// Real 119th-Congress latest actions (production, 2026-12-04).
const FAILED: string[] = [
  'Failed of passage in Senate by Yea-Nay Vote. 50 - 50. Record Vote Number: 654.',
  'Motion to proceed to consideration of measure rejected in Senate by Yea-Nay Vote. 47 - 52. Record Vote Number: 8.',
  'Motion to proceed to consideration of measure rejected in Senate by Voice Vote. (consideration: CR S2268)',
  'Motion to discharge Senate Committee on Foreign Relations rejected by Yea-Nay Vote. 49 - 50. Record Vote Number: 216. (consideration: CR S4357)',
  'Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 51 - 45. Record Vote Number: 100. (CR S1455-1456)',
  'Upon reconsideration, cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 53 - 43. Record Vote Number: 609.',
  'Cloture, not having achieved 60 votes in the affirmative, was not invoked in Senate by Yea-Nay Vote. 43 - 37. Record Vote Number: 633. (CR S8501)',
  'Motion to table the motion to reconsider the vote by which S.J. Res. 49 failed of passage (Record Vote No. 225) agreed to in Senate by Yea-Nay Vote. 50 - 49. Record Vote Number: 226.',
  'On motion to suspend the rules and pass the bill Failed by the Yeas and Nays: (2/3 required): 198 - 218 (Roll no. 221).',
  'On motion to suspend the rules and pass Failed by the Yeas and Nays: (2/3 required): 212 - 206 (Roll no. 293).',
  'Indefinitely postponed by Senate by Unanimous Consent.',
  'Laid on the table.',
  'Pursuant to the provisions of H. Res. 1679, H. Res. 1665 is laid on the table.',
  'UNANIMOUS CONSENT REQUEST - Mr. Steil asked unanimous consent that H. Res. 1377 be laid on the table. Agreed to without objection.',
  'On motion to table Agreed to by the Yeas and Nays: 215 - 207, 2 Present (Roll no. 223).',
]

// Look like failures, aren't the measure failing.
const NOT_FAILED: string[] = [
  'Motion to reconsider laid on the table Agreed to without objection.',
  'Rule H. Res. 1175 failed passage of House.',
  'POSTPONED PROCEEDINGS - Pursuant to clause 1(c) of rule XIX, the Chair announced that further proceedings on H.R. 2312 is postponed.',
  'VACATING PROCEEDINGS - Mr. Steil asked unanimous consent that the ordering of a recorded vote on the question of reconsideration of the vote on adoption on H. Res. 1398 be vacated to the end that the motion to reconsider be laid on the table. Agreed to without objection.',
  'Motion to proceed to consideration of the House message to accompany S. 1318 rejected in Senate by Yea-Nay Vote. 47 - 52. Record Vote Number: 164.',
  'Motion to proceed to consideration of measure withdrawn in Senate. (CR S1234)',
  'Cloture on amendment SA 1234 not invoked in Senate by Yea-Nay Vote. 50 - 48.',
  'S.Amdt. 2001 not agreed to in Senate by Yea-Nay Vote. 45 - 53.',
  'On motion to recommit Failed by the Yeas and Nays: 210 - 215 (Roll no. 300).',
  'Passed Senate without amendment by Yea-Nay Vote. 51 - 48.',
]

describe('isFailedAction', () => {
  it.each(FAILED)('failed: %s', t => expect(isFailedAction(t)).toBe(true))
  it.each(NOT_FAILED)('not failed: %s', t => expect(isFailedAction(t)).toBe(false))
})

describe('failed status', () => {
  it('a never-passed measure whose latest action is a failure is "failed"', () => {
    expect(normalizeBillStatus(FAILED[0], null, 'Senate')).toBe('failed')
  })

  it('overrides earlier stages but never a chamber passage', () => {
    expect(maxStatus('in_committee', 'failed')).toBe('failed')
    expect(maxStatus('reported', 'failed')).toBe('failed')
    // H.Con.Res. 89 passed the House, then failed in the Senate: keep the milestone.
    expect(maxStatus('passed_chamber', 'failed')).toBe('passed_chamber')
  })

  it('the routine tail after a failed vote does not undo it', () => {
    expect(maxStatus('failed', normalizeBillStatus(NOT_FAILED[0]))).toBe('failed')
  })

  it('later passage moves a failed bill on', () => {
    expect(statusFromHistory([FAILED[1], 'Passed Senate without amendment by Voice Vote.'], null, 'Senate')).toBe('passed_chamber')
    expect(maxStatus('failed', 'passed_chamber')).toBe('passed_chamber')
  })

  it('cannot be "enacted" off a stray law entry', () => {
    expect(normalizeBillStatus(FAILED[0], [{ number: '119-1' }], 'Senate')).toBe('failed')
  })

  it('has a label and its own stage group, apart from live bills', () => {
    expect(billStatusLabel('failed').label).toBe('Failed')
    expect(statusesForStage('failed')).toEqual(['failed'])
    expect(statusesForStage('pending')).not.toContain('failed')
  })
})
