// Ceremonial simple resolutions: commemorations, honors, awareness months.
// They are real congressional measures, but they carry no policy and never
// become law. Newest-first, they crowded the top of /bills and the dashboard's
// "Moving this week" ("Honoring the life and impact of Fiona the hippopotamus").
// Default views leave them out; search and the "show ceremonial" link still
// reach every one, so nothing is hidden for good.
//
// Deliberately NOT included: "condemning…" / "expressing the sense of…"
// resolutions. Those are political statements; hiding them by default could
// look like taking a side.

// Only House/Senate simple resolutions qualify. A bill (HR/S) or joint
// resolution titled "Designating…" can carry law (naming a post office is
// still a law), so it stays.
export const CEREMONIAL_TYPES = ['HRES', 'SRES'] as const

// Title openings. Congress.gov titles for simple resolutions are either
// "Recognizing …" (House) or "A resolution recognizing …" (Senate).
const VERBS = [
  'expressing support for the designation',
  'expressing support for the observance', // "…of December 4th as Senior Scam Prevention Day"
  'supporting the designation',
  'supporting the observance',
  'recognizing',
  'honoring',
  'commemorating',
  'celebrating',
  'congratulating',
  'remembering',
  'mourning',
  'designating',
  'observing',
] as const

const PREFIXES = VERBS.flatMap(v => [v, `a resolution ${v}`])

/** True for a ceremonial simple resolution. */
export function isCeremonial(billType: string, title: string | null | undefined): boolean {
  if (!(CEREMONIAL_TYPES as readonly string[]).includes(billType.toUpperCase())) return false
  const t = (title ?? '').trim().toLowerCase()
  return PREFIXES.some(p => t.startsWith(p))
}

/** Prisma `where` fragment matching the same bills as isCeremonial. Use as `NOT: CEREMONIAL_WHERE`. */
export const CEREMONIAL_WHERE = {
  billType: { in: [...CEREMONIAL_TYPES] },
  OR: PREFIXES.map(p => ({ title: { startsWith: p, mode: 'insensitive' as const } })),
}
