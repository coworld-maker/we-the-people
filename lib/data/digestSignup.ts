/**
 * Pure checks for the account-free digest signup (POST /api/digest/subscribe).
 * No DB access — unit-tested directly.
 */
import { lookupZip } from '@/lib/data/zip-lookup'

/** Trimmed + lowercased. The hash of this is the dedupe key. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const e = raw.trim().toLowerCase()
  if (e.length < 6 || e.length > 254) return null
  // Deliberately loose: one @, a dot in the domain, no spaces or angle brackets.
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/.test(e)) return null
  return e
}

export interface SignupPlace { zip: string; state: string; district: string | null }

/**
 * The state + district to store for a ZIP. A district is accepted only if the
 * ZIP actually spans it. When a ZIP spans several districts and none was
 * picked, district is null and the digest covers the senators only — we
 * never guess a House member.
 */
export function resolveSignupPlace(zipRaw: unknown, stateRaw: unknown, districtRaw: unknown): SignupPlace | { error: string } {
  const zip = typeof zipRaw === 'string' ? zipRaw.trim() : ''
  if (!/^\d{5}$/.test(zip)) return { error: 'Enter a valid 5-digit ZIP code.' }
  const found = lookupZip(zip)
  if (!found || found.matches.length === 0) return { error: "We couldn't find that ZIP. Try a nearby one." }

  const state = typeof stateRaw === 'string' ? stateRaw.trim().toUpperCase() : ''
  const district = typeof districtRaw === 'string' ? districtRaw.trim() : ''

  if (state && district) {
    const m = found.matches.find(x => x.state === state && x.district === district)
    if (!m) return { error: "That district isn't one of the districts for this ZIP." }
    return { zip, state: m.state, district: m.district }
  }
  if (found.matches.length === 1) return { zip, state: found.matches[0].state, district: found.matches[0].district }

  // Ambiguous and nothing picked. Senators are per state, so a single-state
  // ZIP still has a right answer for them; a cross-state ZIP needs a pick.
  const states = Array.from(new Set(found.matches.map(x => x.state)))
  const want = state && states.includes(state) ? state : states.length === 1 ? states[0] : null
  if (!want) return { error: 'That ZIP crosses a state line. Pick your district first.' }
  return { zip, state: want, district: null }
}

/**
 * A subscriber's district under the map in force now. The stored district was
 * picked under the map at signup; after a redistricting it can name a seat the
 * ZIP no longer touches. Unambiguous ZIP → its one district. Ambiguous → keep
 * the stored pick only if the ZIP still spans it, else senators only (null);
 * we never guess a House member.
 */
export function currentDistrict(zip: string, state: string, stored: string | null, congress?: number): string | null {
  const found = lookupZip(zip, congress)
  if (!found) return stored
  const inState = found.matches.filter(m => m.state === state)
  if (inState.length === 1) return inState[0].district
  return stored != null && inState.some(m => m.district === stored) ? stored : null
}
