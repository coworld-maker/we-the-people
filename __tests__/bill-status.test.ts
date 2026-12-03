import { describe, it, expect } from 'vitest'
import {
  BILL_STATUSES,
  billStatusLabel,
  BILL_STATUS_LABELS,
  STAGE_GROUPS,
  isCanonicalStatus,
  maxStatus,
  normalizeBillStatus,
  statusFromHistory,
  statusesForStage,
} from '@/lib/bill-status'

/**
 * Regression cover for the status-pollution bug.
 *
 * sync-voted-bills wrote the RAW Congress.gov action text into Bill.status,
 * leaving 76 rows with values like "Became Public Law No: 119-50." — 10 of
 * which were enacted laws that no status filter could match. These tests hold
 * the invariants that make that class of bug impossible to reintroduce
 * silently. They are pure (no DB) so they run in CI, which has no database.
 */

// Real values taken from production before the backfill.
const POLLUTED_FROM_PRODUCTION: Array<[string, string]> = [
  ['Became Public Law No: 119-50.', 'enacted'],
  ['Became Public Law No: 119-8.', 'enacted'],
  ['Received in the Senate and Read twice and referred to the Committee on Finance.', 'passed_chamber'],
  ['Received in the Senate and Read twice and referred to the Committee on the Judiciary.', 'passed_chamber'],
  ['Received in the Senate.', 'passed_chamber'],
  ['Read the second time. Placed on Senate Legislative Calendar under General Orders. Calendar No. 156.', 'reported'],
  ['Message on House action received in Senate and at desk: House requests a conference.', 'resolving_differences'],
]

describe('normalizeBillStatus', () => {
  it('always returns a canonical status, whatever the input', () => {
    const inputs = [
      undefined, null, '', '   ', 'Introduced', 'total gibberish 12345',
      'Sponsor introductory remarks on measure.',
      ...POLLUTED_FROM_PRODUCTION.map(([text]) => text),
    ]
    for (const input of inputs) {
      const out = normalizeBillStatus(input as string | null | undefined)
      expect(isCanonicalStatus(out), `"${input}" produced "${out}"`).toBe(true)
    }
  })

  it('maps the exact strings that polluted production', () => {
    for (const [text, expected] of POLLUTED_FROM_PRODUCTION) {
      expect(normalizeBillStatus(text), text).toBe(expected)
    }
  })

  it('counts a laws entry only when the actions show the bill got through a chamber', () => {
    // H.R. 766 (2026-12): GovInfo listed PL 119-120 — which is S. 766 — on a
    // House bill that was only introduced. It must not read as enacted.
    expect(normalizeBillStatus('Introduced in House', [{ type: 'Public Law', number: '119-120' }], 'House'))
      .toBe('introduced')
    expect(normalizeBillStatus('Referred to the House Committee on Ways and Means.', [{ number: '119-1' }]))
      .toBe('in_committee')
    // H.R. 10159: real law whose latest action is the step before signing.
    expect(normalizeBillStatus('Presented to President.', [{ type: 'Public Law', number: '119-146' }], 'House'))
      .toBe('enacted')
    expect(normalizeBillStatus('Received in the Senate.', [{ number: '119-1' }], 'House')).toBe('enacted')
    // The action itself is proof, with or without a laws entry.
    expect(normalizeBillStatus('Signed by President.', null, 'House')).toBe('enacted')
    expect(normalizeBillStatus('Became Public Law No: 119-138.', [], 'House')).toBe('enacted')
  })

  it('falls back to introduced for empty input, not to raw text', () => {
    expect(normalizeBillStatus('')).toBe('introduced')
    expect(normalizeBillStatus(null)).toBe('introduced')
    expect(normalizeBillStatus(undefined)).toBe('introduced')
  })

  it('prefers the later stage when several keywords appear', () => {
    // A bill that became law still mentions its committee history.
    expect(normalizeBillStatus('Referred to committee. Passed House. Became Public Law No: 119-2.'))
      .toBe('enacted')
    expect(normalizeBillStatus('Passed House. Passed Senate.')).toBe('passed_both')
  })

  it('is case-insensitive', () => {
    expect(normalizeBillStatus('BECAME PUBLIC LAW NO: 119-4.')).toBe('enacted')
    expect(normalizeBillStatus('referred to the committee on finance')).toBe('in_committee')
  })
})

// Real 119th-Congress action wordings (GovInfo BILLSTATUS), checked 2026-12-03.
describe('normalizeBillStatus: resolutions, failures and procedural motions', () => {
  it('counts a resolution being agreed to as passing its chamber', () => {
    for (const t of [
      'Submitted in the Senate, considered, and agreed to without amendment and with a preamble by Unanimous Consent.',
      'Resolution agreed to in Senate without amendment and with a preamble by Unanimous Consent. (consideration: CR S1789)',
      'Passed/agreed to in House: On agreeing to the resolution Agreed to without objection.',
      'Message on Senate action sent to the House.',
    ]) expect(normalizeBillStatus(t), t).toBe('passed_chamber')
  })

  it('does not count procedural motions or failures as passage', () => {
    for (const t of [
      'Motion to proceed to consideration of measure agreed to in Senate by Yea-Nay Vote. 51 - 47. Record Vote Number: 12.',
      'Failed of passage/not agreed to in Senate: Failed of passage in Senate by Yea-Nay Vote. 48 - 52. Record Vote Number: 3.',
      'Failed of passage/not agreed to in House On agreeing to the resolution Failed by the Yeas and Nays: 200 - 215 (Roll no. 40).',
      'Motion to reconsider laid on the table Agreed to without objection.',
    ]) expect(normalizeBillStatus(t), t).not.toMatch(/passed|enacted/)
  })

  it('treats the second chamber passing a measure as both chambers', () => {
    const t = 'Passed Senate with an amendment by Unanimous Consent.'
    expect(normalizeBillStatus(t, null, 'House')).toBe('passed_both')
    expect(normalizeBillStatus(t, null, 'Senate')).toBe('passed_chamber')
    expect(normalizeBillStatus(t)).toBe('passed_chamber')
  })

  it('recognises private laws and bills sent to the President', () => {
    expect(normalizeBillStatus('Became Private Law No: 119-2.')).toBe('enacted')
    expect(normalizeBillStatus('Presented to President.')).toBe('passed_both')
  })
})

describe('maxStatus / statusFromHistory', () => {
  it('never moves a bill backwards', () => {
    expect(maxStatus('passed_chamber', 'introduced')).toBe('passed_chamber')
    expect(maxStatus('in_committee', 'reported')).toBe('reported')
    expect(maxStatus(null, 'in_committee')).toBe('in_committee')
    expect(maxStatus('garbage', 'introduced')).toBe('introduced')
  })

  it('takes the furthest stage any action reached', () => {
    // A House bill whose latest action is procedural, right after passage.
    expect(statusFromHistory([
      'Introduced in House',
      'Referred to the House Committee on Natural Resources.',
      'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205 (Roll no. 90).',
      'Motion to reconsider laid on the table Agreed to without objection.',
    ], null, 'House')).toBe('passed_chamber')
    // A laws entry with no qualifying action history is not enough (H.R. 766)...
    expect(statusFromHistory([], [{ number: '119-1' }])).toBe('introduced')
    expect(statusFromHistory(['Introduced in House', 'Referred to the Committee on Transportation and Infrastructure.'],
      [{ type: 'Public Law', number: '119-120' }], 'House')).toBe('in_committee')
    // ...but it is once the history shows passage, even if no action says "law".
    expect(statusFromHistory(['Introduced in Senate', 'Passed Senate without amendment by Unanimous Consent.'],
      [{ type: 'Public Law', number: '119-1' }], 'Senate')).toBe('enacted')
    expect(statusFromHistory([])).toBe('introduced')
  })
})

describe('status labels', () => {
  it('every canonical status has a display label', () => {
    // Guards the bug where `resolving_differences` had no label in any of the
    // three files that defined one, so it silently rendered as "Introduced".
    for (const s of BILL_STATUSES) {
      expect(BILL_STATUS_LABELS[s], `no label for "${s}"`).toBeDefined()
      expect(BILL_STATUS_LABELS[s].label.length).toBeGreaterThan(0)
      expect(BILL_STATUS_LABELS[s].cls.length).toBeGreaterThan(0)
    }
  })

  it('has no label for a status that does not exist', () => {
    expect(Object.keys(BILL_STATUS_LABELS).sort()).toEqual([...BILL_STATUSES].sort())
  })

  it('billStatusLabel falls back to Introduced for unknown or raw values', () => {
    // The polluted rows were raw action text; a bad value must never render blank.
    expect(billStatusLabel('Became Public Law No: 119-50.').label).toBe('Introduced')
    expect(billStatusLabel(null).label).toBe('Introduced')
    expect(billStatusLabel('enacted').label).toBe('Enacted')
    expect(billStatusLabel('resolving_differences').label).toBe('In Conference')
  })

  it('does not claim a chamber it cannot know', () => {
    // passed_chamber applies to House AND Senate bills; labelling it
    // "Passed House" mislabelled every Senate bill that passed the Senate.
    expect(BILL_STATUS_LABELS.passed_chamber.label).not.toMatch(/house|senate/i)
  })
})

describe('stage groups', () => {
  it('every canonical status belongs to exactly one stage', () => {
    // If a new status is added without a stage, its bills would vanish from
    // all three tabs on /bills — invisible, with no error.
    for (const s of BILL_STATUSES) {
      const hits = Object.values(STAGE_GROUPS).filter(g => g.includes(s))
      expect(hits.length, `"${s}" appears in ${hits.length} stage groups`).toBe(1)
    }
  })

  it('stage groups contain only canonical statuses', () => {
    for (const group of Object.values(STAGE_GROUPS)) {
      for (const s of group) expect(isCanonicalStatus(s)).toBe(true)
    }
  })

  it('resolves known stages and rejects unknown ones', () => {
    expect(statusesForStage('law')).toEqual(['enacted'])
    expect(statusesForStage('pending')).toContain('in_committee')
    expect(statusesForStage('passed')).toContain('passed_chamber')
    expect(statusesForStage('nonsense')).toBeNull()
    expect(statusesForStage(undefined)).toBeNull()
  })
})
