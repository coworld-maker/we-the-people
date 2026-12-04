import { describe, it, expect } from 'vitest'
import { proceduralNote } from '@/lib/utils/latestAction'
import { nextAction, parseStageHistory } from '@/lib/utils/billStages'

describe('proceduralNote', () => {
  it('explains the motion-to-reconsider tail', () => {
    expect(proceduralNote('Motion to reconsider laid on the table Agreed to without objection.')).toMatch(/final/)
  })
  it('leaves substantive actions alone', () => {
    expect(proceduralNote('Passed Senate with an amendment by Unanimous Consent.')).toBeNull()
    expect(proceduralNote(null)).toBeNull()
  })
})

describe('nextAction', () => {
  const h = parseStageHistory([])
  it('names who acts to reach the next stage, not who acts after it', () => {
    expect(nextAction('passed_both', h)?.whoActs).toMatch(/President/)
    expect(nextAction('reported', h)?.whoActs).toMatch(/floor/i)
  })
  it('is null once enacted', () => {
    expect(nextAction('enacted', h)).toBeNull()
  })
})
