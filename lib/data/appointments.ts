// Joint resolutions that appoint or reappoint a named person to a board —
// almost always citizen regents of the Smithsonian. They're real measures
// (they become law), so unlike ceremonial resolutions they stay in the list,
// but several are introduced together and newest-first they filled most of
// the first screen of /bills (5 of the top 8 on 2026-12-07). /bills folds the
// ones on a page into one expandable row.

const APPOINTMENT = /^providing for the (?:re)?appointment of /i

export function isAppointment(title: string | null | undefined): boolean {
  return APPOINTMENT.test((title ?? '').trim())
}

export type ListItem<T> =
  | { kind: 'bill'; bill: T }
  | { kind: 'appointments'; label: string; bills: T[] }

/**
 * Folds every appointment resolution in `bills` into one item, placed where
 * the first of them was; everything else keeps its order. Fewer than two
 * isn't worth a group, so those stay as plain rows.
 */
export function foldAppointments<T extends { title: string | null }>(bills: T[]): ListItem<T>[] {
  const appts = bills.filter(b => isAppointment(b.title))
  if (appts.length < 2) return bills.map(bill => ({ kind: 'bill' as const, bill }))
  const label = appts.every(b => /smithsonian/i.test(b.title ?? ''))
    ? 'Smithsonian Board of Regents appointments'
    : 'Board appointments'
  const out: ListItem<T>[] = []
  let placed = false
  for (const bill of bills) {
    if (!isAppointment(bill.title)) { out.push({ kind: 'bill', bill }); continue }
    if (!placed) { out.push({ kind: 'appointments', label, bills: appts }); placed = true }
  }
  return out
}
