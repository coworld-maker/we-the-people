/**
 * "Mar 2, 2026" for a calendar date (introduced, latest action). Congress.gov
 * and OpenStates give days, stored as midnight UTC, so formatting them in the
 * reader's own timezone shows the day before anywhere west of London.
 * Not for real moments in time (a comment's createdAt).
 */
export function calendarDate(d: Date | string | null | undefined): string {
  if (!d) return ''
  const dt = new Date(d)
  if (isNaN(dt.getTime())) return ''
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
