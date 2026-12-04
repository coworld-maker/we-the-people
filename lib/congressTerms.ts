/**
 * Helpers for the `terms` block of a Congress.gov member record:
 * { item: [{ chamber: 'Senate', startYear: 2025, endYear: null }, ...] }
 */

/**
 * The member's latest term. Congress.gov doesn't list terms in date order
 * (Kevin Hern's 2018 House term came last, so his House-to-Senate move kept
 * showing a 2018 start), so sort by start year.
 */
export function latestTerm(terms: any): { chamber?: string; startYear?: number; endYear?: number | null } | undefined {
  const items: any[] = Array.isArray(terms?.item) ? terms.item : terms?.item ? [terms.item] : []
  return [...items].sort((a, b) => (a?.startYear ?? 0) - (b?.startYear ?? 0)).at(-1)
}

/**
 * A sitting member's latest term has no end year. Congress.gov can keep
 * currentMember=true after a term closes: Oklahoma's appointed senator Alan
 * Armstrong (term 2026–2026) stayed "current" beside Kevin Hern, who won the
 * seat, so the state showed three senators. Terms end on Jan 3.
 */
export function termHasEnded(terms: any, now = new Date()): boolean {
  const end = Number(latestTerm(terms)?.endYear)
  if (!end) return false
  return now >= new Date(Date.UTC(end, 0, 3))
}

/**
 * First start year among the member's terms in the chamber of their latest
 * term. A House member who moves to the Senate is "new to the Senate". A
 * member returning after a gap keeps their earlier first year (returning, not new).
 */
export function firstYearInChamber(terms: any): number | null {
  const items: any[] = Array.isArray(terms?.item) ? terms.item : terms?.item ? [terms.item] : []
  const chamberOf = (t: any) => String(t?.chamber ?? '').toLowerCase().includes('senate') ? 'senate' : 'house'
  const last = latestTerm(terms)
  if (!last) return null
  const want = chamberOf(last)
  const years = items.filter(t => chamberOf(t) === want).map(t => Number(t?.startYear)).filter(y => Number.isInteger(y) && y > 1700)
  return years.length ? Math.min(...years) : null
}
