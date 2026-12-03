const SENATE_BILL_TYPES = new Set(['HR', 'HRES', 'HJRES', 'HCONRES', 'S', 'SRES', 'SJRES', 'SCONRES'])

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
