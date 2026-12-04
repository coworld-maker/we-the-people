import zipDistricts from './zip-districts.json'
import zipDistricts120 from './zip-districts-120.json'
import { congressForDate } from '@/lib/bill-status'

/**
 * ZIP → congressional district resolution.
 *
 * Source: OpenSourceActivismTech/us-zipcodes-congress (`zccd.csv`), a ZCTA→CD
 * crosswalk. No external API: Google retired the Civic Information API's
 * representative lookup, and Congress.gov's /v3/member silently ignores its
 * zipCode param (it returns an arbitrary member list — we shipped that bug
 * briefly).
 *
 * ── Why this file exists ────────────────────────────────────────────────────
 * The bundled dataset used to store ONE district per ZIP, and both API routes
 * returned it as fact. That was wrong for a fifth of the country:
 *
 *   • 7,299 of 33,774 ZIPs (21.6%) span more than one district
 *   • 109 of those span more than one STATE — so the lookup returned the wrong
 *     senators, not merely the wrong House member
 *
 * The collapsed value was also described in the old code as the "dominant"
 * district. It was not: it matched the FIRST row in the upstream CSV in 7,299
 * of 7,299 cases, and the crosswalk carries no population weighting to make a
 * dominance claim from. ZIP 30165 is Rome, GEORGIA; the first upstream row is
 * AL-3, so the app told those visitors their senators were Alabama's.
 *
 * A ZIP that spans districts has NO single correct answer — the caller must ask
 * the visitor which district is theirs. Do not reintroduce a "pick the first
 * one" default: silently choosing is what made this a bug rather than a gap.
 */

/*
 * ── 120th Congress (from Jan 3, 2027) ───────────────────────────────────────
 * Nine states redrew for 2026 (AL, CA, FL, LA, NC, OH, TN, TX, UT; Missouri's
 * new map was blocked). zip-districts-120.json was built 2026-12-04 from the
 * Census 120th Congress Block Equivalency Files (cd120.zip, Oct 7, 2026) joined
 * to the 2020 ZCTA↔block relationship file, counting a district when the ZCTA
 * has land in it. The same method on the 119th reproduces the Census's own
 * 119th CD↔ZCTA relationship file exactly (24,733 of 24,733 ZIPs in unchanged
 * states). lookupZip picks the map of the Congress sitting on the date, so the
 * switch happens on Jan 3 with the roster, not at deploy time.
 */

export interface ZipMatch {
  /** Two-letter state abbreviation, e.g. "GA". */
  state: string
  /** District number as a string; "0" for at-large states. */
  district: string
}

export interface ZipLookup {
  zip: string
  /** Every district this ZIP touches. Never empty when this is non-null. */
  matches: ZipMatch[]
  /** True when the ZIP spans more than one district — caller MUST disambiguate. */
  ambiguous: boolean
  /** True when the matches span more than one state (senators differ too). */
  crossState: boolean
}

const BY_CONGRESS: Record<number, Record<string, string[]>> = {
  119: zipDistricts as Record<string, string[]>,
  120: zipDistricts120 as Record<string, string[]>,
}

/** The newest map not later than `congress` (the 121st reuses the 120th's until a new file is added). */
function mapFor(congress: number): Record<string, string[]> {
  const known = Object.keys(BY_CONGRESS).map(Number).sort((a, b) => b - a)
  return BY_CONGRESS[known.find(c => c <= congress) ?? known[known.length - 1]]
}

/**
 * Resolve a 5-digit ZIP. Returns null when the ZIP is not a ZCTA at all
 * (PO-box-only ZIPs are the usual cause) — callers should suggest a nearby ZIP
 * rather than guessing.
 */
export function lookupZip(zip: string, congress: number = congressForDate()): ZipLookup | null {
  if (!/^\d{5}$/.test(zip)) return null
  const entries = mapFor(congress)[zip]
  if (!entries || entries.length === 0) return null

  const matches: ZipMatch[] = entries.map(e => {
    const [state, district] = e.split('-')
    return { state, district }
  })

  return {
    zip,
    matches,
    ambiguous: matches.length > 1,
    crossState: new Set(matches.map(m => m.state)).size > 1,
  }
}
