const SENATE_BILL_TYPES = new Set(['HR', 'HRES', 'HJRES', 'HCONRES', 'S', 'SRES', 'SJRES', 'SCONRES'])

/** Accent-insensitive: our roster stores "Luján", senate.gov may say "Lujan". */
const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

/** `state` is the two-letter code, as senate.gov writes it. */
type Senator = { lastName: string; firstName: string; state: string }

export const senatorKey = (s: Pick<Senator, 'lastName' | 'state'>) => `${plain(s.lastName)}_${s.state.toUpperCase()}`

/**
 * Finds a senator in our roster from senate.gov's vote XML, which has no
 * Bioguide id. Last name and state are enough unless a senator follows a
 * namesake: South Carolina had Lindsey, then Darline Graham in 2026, and each
 * was given some of the other's votes. First names only break that tie, since
 * the two sources often spell them differently.
 */
export function senatorMatcher(roster: Array<Senator & { bioguideId: string }>) {
  const byKey = new Map<string, typeof roster>()
  for (const s of roster) byKey.set(senatorKey(s), [...(byKey.get(senatorKey(s)) ?? []), s])
  return (v: Senator): string | undefined => {
    const found = byKey.get(senatorKey(v)) ?? []
    return (found.length > 1 ? found.find(s => plain(s.firstName) === plain(v.firstName)) : found[0])?.bioguideId
  }
}

export type SenateBillRef = { billType: string; billNumber: string }

/** "H.R." + "2347" / "S.Con.Res." + "9" → { billType: 'HR', billNumber: '2347' }. */
function parseDocRef(type: string, number: string): SenateBillRef | null {
  const billType = type.toUpperCase().replace(/[.\s]/g, '')
  const billNumber = number.trim()
  return SENATE_BILL_TYPES.has(billType) && /^\d+$/.test(billNumber) ? { billType, billNumber } : null
}

/**
 * The bill a senate.gov roll-call XML is about. An amendment vote's
 * <document_type> is "S.Amdt." — not a bill type — so those were all skipped:
 * not one Senate amendment vote of the 119th Congress was stored (~175 by
 * 2026-12). The bill being amended is in <amendment_to_document_number>
 * ("H.R. 2347"), the same fallback the House path takes via the Clerk.
 * Amendment questions ("On the Amendment") classify as procedural.
 */
export function senateVoteBillRef(xml: string): SenateBillRef | null {
  const tag = (t: string) => xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1]?.trim() ?? ''
  const direct = parseDocRef(tag('document_type'), tag('document_number'))
  if (direct) return direct
  const m = tag('amendment_to_document_number').match(/^(.*?)\s*(\d+)$/)
  return m ? parseDocRef(m[1], m[2]) : null
}
