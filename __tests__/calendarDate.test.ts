import { afterEach, describe, expect, it } from 'vitest'
import { calendarDate } from '@/lib/utils/calendarDate'

const tz = process.env.TZ
afterEach(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz })

describe('calendarDate', () => {
  it('shows the stored day to a reader west of UTC', () => {
    process.env.TZ = 'America/Los_Angeles'
    // Proves the zone change took effect: the plain call is a day early here.
    expect(new Date('2026-03-02').getDate()).toBe(1)
    expect(calendarDate('2026-03-02')).toBe('Mar 2, 2026')
    expect(calendarDate(new Date('2026-01-01T00:00:00Z'))).toBe('Jan 1, 2026')
  })

  it('is empty for a missing or unreadable date', () => {
    expect(calendarDate(null)).toBe('')
    expect(calendarDate(undefined)).toBe('')
    expect(calendarDate('not a date')).toBe('')
  })
})
