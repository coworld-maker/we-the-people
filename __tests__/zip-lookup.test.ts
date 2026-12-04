import { describe, it, expect } from 'vitest'
import zipDistricts from '@/lib/data/zip-districts.json'
import { lookupZip } from '@/lib/data/zip-lookup'

/**
 * Regression cover for the ZIP→district collapse.
 *
 * The bundled dataset stored ONE district per ZIP and both API routes returned
 * it as fact. 7,299 of 33,774 ZIPs (21.6%) actually span several districts, and
 * 109 span a state line — so those visitors were shown the wrong House member,
 * and in 109 ZIPs the wrong senators. The collapsed value was documented as the
 * "dominant" district but was simply the first row of the upstream CSV in
 * 7,299 of 7,299 cases; the crosswalk carries no population weighting.
 *
 * These tests hold the invariants that make silently picking one district
 * impossible to reintroduce. Pure (no DB, no network) so they run in CI.
 */

const RAW = zipDistricts as Record<string, string[]>

describe('lookupZip', () => {
  it('resolves an unambiguous ZIP to exactly one district', () => {
    const r = lookupZip('30303', 119) // Atlanta
    expect(r).not.toBeNull()
    expect(r!.matches).toEqual([{ state: 'GA', district: '5' }])
    expect(r!.ambiguous).toBe(false)
    expect(r!.crossState).toBe(false)
  })

  it('returns EVERY district for a ZIP that spans several', () => {
    // Real value: this ZIP is split between two Massachusetts districts.
    const r = lookupZip('01002', 119)
    expect(r!.matches).toEqual([
      { state: 'MA', district: '1' },
      { state: 'MA', district: '2' },
    ])
    expect(r!.ambiguous).toBe(true)
    expect(r!.crossState).toBe(false)
  })

  it('flags a ZIP that crosses a state line', () => {
    // 30165 is Rome, GEORGIA. The first upstream row is AL-3, so the old code
    // told these visitors their senators were Alabama's.
    const r = lookupZip('30165', 119)
    expect(r!.matches).toContainEqual({ state: 'GA', district: '14' })
    expect(r!.matches).toContainEqual({ state: 'AL', district: '3' })
    expect(r!.ambiguous).toBe(true)
    expect(r!.crossState).toBe(true)
  })

  it('handles at-large states as district "0"', () => {
    const r = lookupZip('00601', 119)
    expect(r!.matches).toEqual([{ state: 'PR', district: '0' }])
    expect(r!.ambiguous).toBe(false)
  })

  it('returns null rather than guessing for unknown or malformed input', () => {
    expect(lookupZip('00000', 119)).toBeNull()   // not a ZCTA
    expect(lookupZip('1234', 119)).toBeNull()    // too short
    expect(lookupZip('123456', 119)).toBeNull()  // too long
    expect(lookupZip('abcde', 119)).toBeNull()
    expect(lookupZip('', 119)).toBeNull()
  })

  it('never returns an empty match list alongside a non-null result', () => {
    for (const zip of ['30303', '01002', '30165', '00601']) {
      const r = lookupZip(zip, 119)
      expect(r!.matches.length).toBeGreaterThan(0)
    }
  })
})

describe('zip-districts dataset', () => {
  it('preserves multi-district ZIPs instead of collapsing them', () => {
    // The whole point of the fix. If someone regenerates this file with a
    // "pick the dominant one" step, this count drops to zero and fails here.
    const multi = Object.values(RAW).filter(v => v.length > 1)
    expect(multi.length).toBeGreaterThan(7000)
  })

  it('still contains the cross-state ZIPs that produced wrong senators', () => {
    const crossState = Object.values(RAW).filter(
      v => new Set(v.map(x => x.split('-')[0])).size > 1
    )
    expect(crossState.length).toBeGreaterThanOrEqual(100)
  })

  it('stores every entry as a non-empty array of STATE-DISTRICT strings', () => {
    for (const [zip, v] of Object.entries(RAW)) {
      expect(Array.isArray(v), `${zip} is not an array`).toBe(true)
      expect(v.length, `${zip} is empty`).toBeGreaterThan(0)
      for (const entry of v) {
        expect(entry, `${zip} has malformed entry "${entry}"`).toMatch(/^[A-Z]{2}-\d+$/)
      }
    }
  })

  it('has no duplicate districts within a single ZIP', () => {
    for (const [zip, v] of Object.entries(RAW)) {
      expect(new Set(v).size, `${zip} repeats a district`).toBe(v.length)
    }
  })
})

// ── 120th Congress map (from Jan 3, 2027) ──────────────────────────────────
import zip120 from '@/lib/data/zip-districts-120.json'
const RAW120 = zip120 as Record<string, string[]>

describe('120th Congress ZIP map', () => {
  // House seats per state are unchanged from the 119th (same apportionment);
  // a redrawn map must still use exactly these district numbers.
  const SEATS: Record<string, number> = { AL: 7, CA: 52, FL: 28, LA: 6, NC: 14, OH: 15, TN: 9, TX: 38, UT: 4 }
  it('every redrawn state has exactly its seats, numbered 1..N', () => {
    for (const [st, n] of Object.entries(SEATS)) {
      const ds = new Set(Object.values(RAW120).flat().filter(x => x.startsWith(st + '-')).map(x => Number(x.split('-')[1])))
      expect([...ds].sort((a, b) => a - b), st).toEqual(Array.from({ length: n }, (_, i) => i + 1))
    }
  })
  it('same shape as the 119th file and still keeps multi-district ZIPs', () => {
    expect(Object.keys(RAW120).length).toBeGreaterThan(33000)
    expect(Object.values(RAW120).filter(v => v.length > 1).length).toBeGreaterThan(5000)
    for (const [zip, v] of Object.entries(RAW120)) for (const e of v) expect(e, zip).toMatch(/^[A-Z]{2}-\d+$/)
  })
  it('Austin 78701 picks up the new TX-10 (Census geocoder: Capitol is TX-10 in the 120th)', () =>
    expect(lookupZip('78701', 120)?.matches).toContainEqual({ state: 'TX', district: '10' }))
  it('an unchanged state matches the 119th', () =>
    expect(lookupZip('30303', 120)).toEqual(lookupZip('30303', 119)))
  it('the 121st falls back to the newest map we have', () =>
    expect(lookupZip('78701', 121)).toEqual(lookupZip('78701', 120)))
})
