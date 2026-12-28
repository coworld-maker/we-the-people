import { describe, it, expect } from 'vitest'
import { execFileSync } from 'child_process'
import { readFileSync } from 'fs'
import { congressForDate, sessionForDate, congressEndYear } from '@/lib/bill-status'

const at = (iso: string) => new Date(`${iso}T12:00:00Z`)

describe('session and end year', () => {
  it('session flips on Jan 3', () => {
    expect(sessionForDate(at('2026-12-04'))).toBe(2)
    expect(sessionForDate(at('2027-01-02'))).toBe(2)
    expect(sessionForDate(at('2027-01-03'))).toBe(1)
    expect(sessionForDate(at('2028-01-03'))).toBe(2)
  })
  it('end year', () => {
    expect(congressEndYear(119)).toBe(2027)
    expect(congressEndYear(120)).toBe(2029)
  })
})

// Senate votes are matched to senators by name from our roster. If they sync
// before a new senator is on it, that senator's votes are lost for good.
describe('Senate vote jobs wait for the roster', () => {
  const yml = readFileSync('.github/workflows/sync-bills.yml', 'utf8')
  const job = (name: string) => yml.split(/^(?=  [a-z][a-z0-9-]*:\s*$)/m).find(b => b.startsWith(`  ${name}:`)) ?? ''
  for (const name of ['sync-senate-votes-s1', 'sync-senate-votes-s2']) {
    it(name, () => {
      expect(job('sync-representatives')).not.toBe('')
      expect(job(name)).toMatch(/^    needs: sync-representatives$/m)
      expect(job(name)).toMatch(/^    if: .*!cancelled\(\) && contains\(fromJSON\('\["success","skipped"\]'\), needs\.sync-representatives\.result\)/m)
    })
  }
})

// The nightly workflow can't import TypeScript, so it has its own copy of the
// rule. They must agree, or the sync and the site disagree about which
// Congress is sitting.
describe('workflow script matches congressForDate', () => {
  const run = (today: string) => Object.fromEntries(
    execFileSync('python3', ['.github/scripts/congress_now.py'], { env: { ...process.env, TODAY: today } })
      .toString().trim().split('\n').map(l => l.split('=') as [string, string]))
  const dates = ['2025-01-02', '2025-01-03', '2026-01-02', '2026-01-03', '2026-12-04', '2027-01-02', '2027-01-03', '2027-04-07', '2027-04-08', '2028-06-01', '2029-01-03']
  for (const d of dates) {
    it(d, () => {
      const out = run(d)
      const c = congressForDate(at(d))
      const s = sessionForDate(at(d))
      expect(Number(out.CONGRESS)).toBe(c)
      expect(Number(out.S1_CONGRESS)).toBe(c)
      expect(Number(out.S2_CONGRESS)).toBe(s === 2 ? c : c - 1)
    })
  }
  it('keeps the old Congress syncing for its first 95 days only', () => {
    expect(run('2027-01-03').PREV_CONGRESS).toBe('119')
    expect(run('2027-04-08').PREV_CONGRESS).toBe('')
    expect(run('2026-12-04').PREV_CONGRESS).toBe('')
  })
})
