/**
 * Readable bill URLs: /bills/119-hr-5304 instead of /bills/<cuid>.
 *
 * The slug is "<congress>-<type>-<number>", lower case — the same three fields
 * as Bill's @@unique([congress, billType, billNumber]), so every slug names at
 * most one bill. Old /bills/<cuid> links still work: the bill page looks the
 * bill up by either form and permanently redirects anything that isn't the
 * canonical slug (see resolveBillPage in components/bills/BillDetailView.tsx).
 */

export interface BillKey {
  congress: string
  billType: string
  billNumber: string
}

// Any letters for the type, not a fixed list: a type Congress.gov adds later
// must still round-trip, or an old link would redirect to a slug that 404s.
// (A cuid never parses: it has no hyphens.)
const SLUG_RE = /^(\d{1,3})-([a-z]{1,8})-(\d{1,5})$/i

/** "119-hr-5304" */
export function billSlug(bill: BillKey): string {
  return `${bill.congress}-${bill.billType.toLowerCase()}-${bill.billNumber}`
}

/** "/bills/119-hr-5304" — the path every link to a bill page should use. */
export function billPath(bill: BillKey): string {
  return `/bills/${billSlug(bill)}`
}

/**
 * Link for a bill row that may or may not carry its key fields: the readable
 * slug when it does, else the id (which the bill page redirects to the slug).
 */
// The key fields are required (nullable) so a query that forgot to select them
// fails to compile instead of quietly producing the redirecting id link.
export function billHref(b: { id: string; congress: string | null; billType: string | null; billNumber: string | null }): string {
  return b.congress && b.billType && b.billNumber
    ? billPath({ congress: b.congress, billType: b.billType, billNumber: b.billNumber })
    : `/bills/${b.id}`
}

/** The bill a slug names, or null when the text isn't a bill slug (e.g. an old cuid). */
export function parseBillSlug(text: string): BillKey | null {
  const m = SLUG_RE.exec(text)
  if (!m) return null
  // Drop leading zeros so "119-hr-05304" can't miss the stored "5304".
  return { congress: String(Number(m[1])), billType: m[2].toUpperCase(), billNumber: String(Number(m[3])) }
}

/** Prisma unique-where for a /bills/[id] URL segment: a slug, or else an id. */
export function billWhere(param: string) {
  const key = parseBillSlug(param)
  return key ? { congress_billType_billNumber: key } : { id: param }
}
