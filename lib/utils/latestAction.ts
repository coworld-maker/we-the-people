/**
 * Congress.gov's "latest action" is often same-day procedural housekeeping —
 * "Motion to reconsider laid on the table Agreed to without objection." — which
 * follows nearly every floor vote and means nothing to most readers. We don't
 * store the full action history (Bill.actions is empty), so instead of hiding
 * it we say what it means.
 */
export const PROCEDURAL_TAIL = /motion to reconsider|laid on the table/i

export function proceduralNote(latestText: string | null | undefined): string | null {
  return latestText && PROCEDURAL_TAIL.test(latestText)
    ? 'A routine formality after a vote: it makes that vote final.'
    : null
}
