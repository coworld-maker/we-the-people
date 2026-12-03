/**
 * 2026 general election results (Nov 3, 2026), entered by hand.
 *
 * Checked 2026-12-02. Every winner below was confirmed in two independent
 * places: the race calls on Fox News's results pages (Senate and governor
 * calls are Fox's own decision desk; House calls are the AP's) and
 * Wikipedia's 2026 Senate, gubernatorial and House election articles.
 * Where the two disagree, leave the race out; for these rows they didn't.
 * These are news-organization calls, not certified results: each state
 * certifies its own. Update RESULTS_CHECKED with any row.
 *
 * Nonpartisan rule: only who won, the main opponent, and whether the seat
 * changed party. No margins, no commentary.
 */

import type { PartyCode } from '@/lib/data/senateRaces'
import { STATE_NAME_BY_CODE } from '@/lib/data/state-impact-weights'

export const RESULTS_CHECKED = 'Dec 2, 2026'

export interface SenateResult {
  state: string
  winner: string
  party: PartyCode
  opponent: string
  opponentParty: PartyCode
  /** The seat changed party. */
  flip: boolean
  /** Special election for the Class 3 seat (term ends Jan 2029). */
  special?: boolean
}

const s = (
  state: string, winner: string, party: PartyCode,
  opponent: string, opponentParty: PartyCode, flip = false, special = false,
): SenateResult => ({ state, winner, party, opponent, opponentParty, flip, ...(special ? { special } : {}) })

/** All 35 Senate races, alphabetical by state; the two specials included. */
export const SENATE_RESULTS_2026: SenateResult[] = [
  s('AL', 'Barry Moore', 'R', 'Everett Wess', 'D'),
  s('AK', 'Mary Peltola', 'D', 'Dan Sullivan', 'R', true),
  s('AR', 'Tom Cotton', 'R', 'Hallie Shoffner', 'D'),
  s('CO', 'John Hickenlooper', 'D', 'Mark Baisley', 'R'),
  s('DE', 'Chris Coons', 'D', 'Michael Katz', 'R'),
  s('FL', 'Ashley Moody', 'R', 'Angie Nixon', 'D', false, true),
  s('GA', 'Jon Ossoff', 'D', 'Mike Collins', 'R'),
  s('ID', 'Jim Risch', 'R', 'Todd Achilles', 'I'),
  s('IL', 'Juliana Stratton', 'D', 'Don Tracy', 'R'),
  s('IA', 'Josh Turek', 'D', 'Ashley Hinson', 'R', true),
  s('KS', 'Adam Hamilton', 'D', 'Roger Marshall', 'R', true),
  s('KY', 'Andy Barr', 'R', 'Charles Booker', 'D'),
  s('LA', 'Julia Letlow', 'R', 'Jamie Davis', 'D'),
  s('ME', 'Troy Jackson', 'D', 'Susan Collins', 'R', true),
  s('MA', 'Ed Markey', 'D', 'John Deaton', 'R'),
  s('MI', 'Abdul El-Sayed', 'D', 'Mike Rogers', 'R'),
  s('MN', 'Peggy Flanagan', 'D', 'Michele Tafoya', 'R'),
  s('MS', 'Scott Colom', 'D', 'Cindy Hyde-Smith', 'R', true),
  s('MT', 'Kurt Alme', 'R', 'Seth Bodnar', 'I'),
  s('NE', 'Pete Ricketts', 'R', 'Dan Osborn', 'I'),
  s('NH', 'Chris Pappas', 'D', 'John E. Sununu', 'R'),
  s('NJ', 'Cory Booker', 'D', 'Justin Murphy', 'R'),
  s('NM', 'Ben Ray Luján', 'D', 'Larry Marker', 'R'),
  s('NC', 'Roy Cooper', 'D', 'Michael Whatley', 'R', true),
  s('OH', 'Sherrod Brown', 'D', 'Jon Husted', 'R', true, true),
  s('OK', 'Kevin Hern', 'R', 'N’Kiyla Jasmine Thomas', 'D'),
  s('OR', 'Jeff Merkley', 'D', 'David Brock Smith', 'R'),
  s('RI', 'Jack Reed', 'D', 'Raymond McKay', 'R'),
  s('SC', 'Annie Andrews', 'D', 'Darline Graham', 'R', true),
  s('SD', 'Mike Rounds', 'R', 'Brian Bengs', 'I'),
  s('TN', 'Bill Hagerty', 'R', 'Marquita Bradshaw', 'D'),
  s('TX', 'James Talarico', 'D', 'Ken Paxton', 'R', true),
  s('VA', 'Mark Warner', 'D', 'Bert Mizusawa', 'R'),
  s('WV', 'Shelley Moore Capito', 'R', 'Rachel Fetty Anderson', 'D'),
  s('WY', 'Harriet Hageman', 'R', 'James W. Byrd', 'D'),
]

/** The Senate that convenes Jan 3, 2027. Both independents caucus with Democrats. */
export const SENATE_AFTER_2026 = { d: 54, i: 2, r: 44 }

/** Winners of the key governor races in lib/data/governorRaces.ts, by state. */
export const GOV_WINNERS_2026: Record<string, string> = {
  AZ: 'Katie Hobbs',
  CA: 'Xavier Becerra',
  FL: 'Byron Donalds',
  GA: 'Keisha Lance Bottoms',
  IA: 'Rob Sand',
  KS: 'Cindy Holscher',
  MI: 'Jocelyn Benson',
  NV: 'Aaron Ford',
  NY: 'Kathy Hochul',
  OH: 'Amy Acton',
  PA: 'Josh Shapiro',
  TX: 'Gina Hinojosa',
  WI: 'David Crowley',
}

/** House seats called so far; the rest are still being decided. */
export const HOUSE_RESULTS_2026 = {
  d: 259,
  r: 173,
  /** Democrats' net gain in seats, per the same race calls. */
  netChangeD: 45,
  pending: [
    'Louisiana’s 5th and 6th districts go to a Dec 12 runoff',
    'Minnesota’s 1st district is in a recount',
  ],
}

// ── Matching a sitting senator to their 2026 race ───────────────────────────

const plainName = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * "first initial + last name" from "Susan M. Collins", "Collins, Susan M." or
 * "Ben Ray Luján", minus Jr./III. The initial keeps Lindsey Graham from
 * matching Darline Graham's race while letting Jim/James Risch through.
 */
function nameKey(name: string): string {
  let first: string, last: string
  if (name.includes(',')) {
    const [l, f = ''] = name.split(',')
    last = l; first = f
  } else {
    const parts = name.replace(/,?\s+(jr\.?|sr\.?|ii|iii|iv)$/i, '').trim().split(/\s+/)
    last = parts.at(-1) ?? ''; first = parts[0] ?? ''
  }
  const l = plainName(last.trim()).split(/\s+/).at(-1) ?? ''
  const f = plainName(first.trim()).charAt(0)
  return l && f ? `${f} ${l}` : ''
}

/**
 * How a sitting senator did on Nov 3, 2026, matched on state, first initial and last name.
 * Null when their name isn't in that state's race: not up this cycle, or
 * retiring. We don't guess which: the results list doesn't say whose seat
 * was up, and a wrong "retiring" label is worse than none.
 */
export function senate2026OutcomeFor(
  state: string,
  name: string,
): { outcome: 'won' | 'lost'; race: SenateResult } | null {
  const code = state.length === 2
    ? state.toUpperCase()
    : Object.entries(STATE_NAME_BY_CODE).find(([, n]) => n.toLowerCase() === state.toLowerCase())?.[0]
  const race = SENATE_RESULTS_2026.find(r => r.state === code)
  if (!race) return null
  const key = nameKey(name)
  if (!key) return null
  if (nameKey(race.winner) === key) return { outcome: 'won', race }
  if (nameKey(race.opponent) === key) return { outcome: 'lost', race }
  return null
}

// ── Delegations from Jan 3, 2027 (the 120th Congress) ───────────────────────

export interface Delegation2027 {
  /** House seats won Nov 3; `undecided` are runoffs and recounts still open. */
  house: { D: number; R: number; undecided: number }
  /** Today's senators with each 2026 seat swapped for its winner. */
  senate: { D: number; R: number; I: number }
}

const d = (hD: number, hR: number, sD: number, sR: number, sI = 0, undecided = 0): Delegation2027 =>
  ({ house: { D: hD, R: hR, undecided }, senate: { D: sD, R: sR, I: sI } })

/**
 * Per-state makeup of the incoming Congress. House rows: every state's seat
 * breakdown on Fox News's state results pages (AP race calls) matched
 * Wikipedia's per-state table, checked Dec 2, 2026. Senate rows are derived
 * from the sitting senators plus SENATE_RESULTS_2026; the tests pin both
 * chambers to the national totals above.
 */
export const DELEGATIONS_2027: Record<string, Delegation2027> = {
  AL: d(2, 5, 0, 2),   AK: d(0, 1, 1, 1),   AZ: d(5, 4, 2, 0),   AR: d(0, 4, 0, 2),
  CA: d(48, 4, 2, 0),  CO: d(7, 1, 2, 0),   CT: d(5, 0, 2, 0),   DE: d(1, 0, 2, 0),
  FL: d(8, 20, 0, 2),  GA: d(5, 9, 2, 0),   HI: d(2, 0, 2, 0),   ID: d(0, 2, 0, 2),
  IL: d(14, 3, 2, 0),  IN: d(3, 6, 0, 2),   IA: d(3, 1, 1, 1),   KS: d(1, 3, 1, 1),
  KY: d(2, 4, 0, 2),   LA: d(1, 3, 0, 2, 0, 2), ME: d(1, 1, 1, 0, 1), MD: d(7, 1, 2, 0),
  MA: d(9, 0, 2, 0),   MI: d(9, 4, 2, 0),   MN: d(4, 3, 2, 0, 0, 1), MS: d(1, 3, 1, 1),
  MO: d(3, 5, 0, 2),   MT: d(1, 1, 0, 2),   NE: d(1, 2, 0, 2),   NV: d(4, 0, 2, 0),
  NH: d(2, 0, 2, 0),   NJ: d(11, 1, 2, 0),  NM: d(3, 0, 2, 0),   NY: d(20, 6, 2, 0),
  NC: d(11, 3, 1, 1),  ND: d(0, 1, 0, 2),   OH: d(8, 7, 1, 1),   OK: d(0, 5, 0, 2),
  OR: d(5, 1, 2, 0),   PA: d(11, 6, 1, 1),  RI: d(2, 0, 2, 0),   SC: d(2, 5, 1, 1),
  SD: d(0, 1, 0, 2),   TN: d(1, 8, 0, 2),   TX: d(14, 24, 1, 1), UT: d(1, 3, 0, 2),
  VT: d(1, 0, 1, 0, 1), VA: d(8, 3, 2, 0),  WA: d(8, 2, 2, 0),   WV: d(0, 2, 0, 2),
  WI: d(4, 4, 1, 1),   WY: d(0, 1, 0, 2),
}
