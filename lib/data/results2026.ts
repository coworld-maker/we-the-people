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
