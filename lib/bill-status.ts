/**
 * Single source of truth for a bill's legislative stage.
 *
 * There were three writers with three behaviours: sync-bills normalized with
 * one rule set, billService with a slightly different one, and sync-voted-bills
 * wrote the RAW latest-action text straight into the column
 * (`const status = latestActionText ?? 'Introduced'`). That polluted 76 rows
 * with values like "Became Public Law No: 119-50." and "Received in the Senate
 * and Read twice and referred to the Committee on Finance." — 10 of which were
 * actual enacted laws that no status filter could ever find.
 *
 * Every writer must go through normalizeBillStatus().
 */

export const BILL_STATUSES = [
  'introduced',
  'in_committee',
  'reported',
  // Not a stage on the path but ranked here on purpose: a failed floor vote
  // outranks introduced/in-committee/reported (so a later procedural action
  // can't demote it back), while actually passing a chamber outranks the
  // failure — a bill that passed the House and was then blocked in the
  // Senate keeps "Passed Chamber", and a failed bill that later passes moves on.
  'failed',
  'passed_chamber',
  'passed_both',
  'resolving_differences',
  'enacted',
] as const

export type BillStatus = (typeof BILL_STATUSES)[number]

export function isCanonicalStatus(s: string | null | undefined): s is BillStatus {
  return !!s && (BILL_STATUSES as readonly string[]).includes(s)
}

/**
 * Derive the stage from Congress.gov's latest-action text. Order matters:
 * later stages are checked first, because a bill that became law also mentions
 * earlier steps in its history.
 */
// Wording that means the SENATE passed/adopted the measure, and the same for
// the House. "Agreed to" is how resolutions pass, but the bare phrase is not
// used: procedural motions are "agreed to" as well ("Motion to proceed to
// consideration of measure agreed to in Senate", "Motion to reconsider laid on
// the table Agreed to"), and failures read "Failed of passage/not agreed to in
// Senate". Each phrase below was checked against every 119th-Congress action.
const SENATE_PASSED = [
  'passed senate', 'passed/agreed to in senate', 'resolution agreed to in senate',
  'submitted in the senate, considered, and agreed to', 'message on senate action sent to the house',
]
const HOUSE_PASSED = ['passed house', 'passed/agreed to in house', 'resolution agreed to in house']
const FAILED = ['failed of passage', 'not agreed to']

/**
 * Latest actions that mean a floor vote on the MEASURE ITSELF failed, or it
 * was set aside. Built from every 119th-Congress latest action (2026-12-04).
 * Deliberately not here: amendment votes, a failed procedural rule ("Rule
 * H. Res. 123 failed passage of House" is about the rule), failed motions to
 * recommit (good for the bill), "postponed proceedings", and "Motion to
 * reconsider laid on the table" (the routine tail after a vote).
 */
const FAILED_MEASURE: RegExp[] = [
  /^failed of passage/,
  /^on (passage|agreeing to the (resolution|concurrent resolution|joint resolution))\b.*\bfailed\b/,
  /^on motion to suspend the rules and (pass|agree)\b.*\bfailed\b/,
  /^(resolution|joint resolution|concurrent resolution) not agreed to/,
  /^motion to proceed to consideration of measure rejected/,
  /^motion to discharge senate committee\b.*\brejected\b/,
  /\bcloture\b(?!.*\bamendment\b).*\bnot invoked\b/,
  /\bthe vote by which [^()]*failed of passage\b.*\bagreed to\b/,   // tabling the motion to reconsider a failed passage vote
  /^indefinitely postponed/,
  /^laid on the table\.?$/,
  /\bh\. ?res\. \d+ is laid on the table\b/,
  /\bunanimous consent that h\. ?res\. \d+ be laid on the table\b/,
  /^on motion to table agreed to\b/,
]

/** True when the action text says the measure failed a floor vote or was set aside. */
export function isFailedAction(text: string | null | undefined): boolean {
  const t = (text || '').toLowerCase().trim()
  return !!t && FAILED_MEASURE.some(re => re.test(t))
}

/**
 * A `laws` entry alone is not proof of enactment. Upstream data has attached
 * one bill's public law to a different bill with the same number (GovInfo
 * listed PL 119-120 — S. 766 — on H.R. 766, a bill that was only introduced),
 * and because statuses never move backwards, a false "enacted" would stick.
 * So a law entry counts only when the bill's own actions show it got through
 * at least one chamber; actions that themselves say "became law" / "signed by
 * President" count on their own.
 */
function lawsCorroborated(laws: unknown[] | null | undefined, actionStatus: BillStatus): boolean {
  return !!laws && laws.length > 0 && statusRank(actionStatus) >= statusRank('passed_chamber')
}

export function normalizeBillStatus(
  latestActionText?: string | null,
  laws?: unknown[] | null,
  originChamber?: string | null,
): BillStatus {
  const fromText = statusFromActionText(latestActionText, originChamber)
  return lawsCorroborated(laws, fromText) ? 'enacted' : fromText
}

function statusFromActionText(latestActionText: string | null | undefined, originChamber: string | null | undefined): BillStatus {
  const t = (latestActionText || '').toLowerCase()
  if (!t) return 'introduced'

  if (
    t.includes('became public law') || t.includes('became private law') || t.includes('signed by president')
  ) return 'enacted'
  if (isFailedAction(t)) return 'failed'
  const failed = FAILED.some(p => t.includes(p))
  const senate = !failed && SENATE_PASSED.some(p => t.includes(p))
  const house = !failed && HOUSE_PASSED.some(p => t.includes(p))
  if (senate && house) return 'passed_both'
  if (t.includes('presented to president') || t.includes('cleared for white house')) return 'passed_both'
  if (t.includes('resolving differences') || t.includes('conference')) return 'resolving_differences'
  // A measure only reaches the second chamber's floor after passing its own,
  // so the second chamber passing it means both have.
  const origin = (originChamber || '').toLowerCase()
  if ((origin === 'house' && senate) || (origin === 'senate' && house)) return 'passed_both'
  if (
    senate || house ||
    t.includes('held at the desk') || t.includes('received in the senate') ||
    t.includes('received in the house')
  ) return 'passed_chamber'
  if (
    t.includes('reported') || t.includes('placed on senate legislative calendar') ||
    t.includes('placed on the union calendar') || t.includes('placed on the house calendar')
  ) return 'reported'
  if (
    t.includes('referred to') || t.includes('committee') ||
    t.includes('hearing') || t.includes('subcommittee')
  ) return 'in_committee'

  return 'introduced'
}

/** Position in the legislative process; higher is further along. */
export function statusRank(s: string | null | undefined): number {
  return isCanonicalStatus(s) ? BILL_STATUSES.indexOf(s) : -1
}

/**
 * The further-along of two statuses. A bill never moves backwards, but its
 * latest action can read like an earlier stage ("Motion to reconsider laid on
 * the table" right after passage), so writers keep the stored status when the
 * new action alone would demote it.
 */
export function maxStatus(stored: string | null | undefined, next: BillStatus): BillStatus {
  return statusRank(stored) > statusRank(next) ? (stored as BillStatus) : next
}

/** The furthest stage any action in a bill's history reached. */
export function statusFromHistory(
  actionTexts: Array<string | null | undefined>,
  laws?: unknown[] | null,
  originChamber?: string | null,
): BillStatus {
  let best: BillStatus = 'introduced'
  for (const text of actionTexts) best = maxStatus(best, statusFromActionText(text, originChamber))
  return lawsCorroborated(laws, best) ? 'enacted' : best
}

/**
 * Display labels — the single source. These were previously redefined in three
 * files, which had already drifted: TrackedBills labelled `passed_chamber` as
 * "Passed House", so a Senate bill that passed the SENATE was captioned
 * "Passed House". None of the three had a label for `resolving_differences`,
 * so that bill silently rendered as "Introduced".
 */
export const BILL_STATUS_LABELS: Record<BillStatus, { label: string; cls: string }> = {
  enacted:               { label: 'Enacted',         cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  passed_both:           { label: 'Passed Both',     cls: 'bg-green-50 text-green-700 border-green-200' },
  resolving_differences: { label: 'In Conference',   cls: 'bg-teal-50 text-teal-700 border-teal-200' },
  passed_chamber:        { label: 'Passed Chamber',  cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  reported:              { label: 'Reported',        cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  failed:                { label: 'Failed',          cls: 'bg-red-50 text-red-700 border-red-200' },
  // Neutral: about 8 in 10 bills are here, so orange made most of every list
  // look like a warning. /bills rows name the committee instead when they can.
  in_committee:          { label: 'In Committee',    cls: 'bg-[--surface-secondary] text-[--text-secondary] border-[--border]' },
  introduced:            { label: 'Introduced',      cls: 'bg-gray-50 text-gray-600 border-gray-200' },
}

/**
 * Safe accessor: `Bill.status` is a plain string at the call site, so indexing
 * the typed record directly doesn't compile. Unknown values fall back to
 * "Introduced" rather than rendering a blank badge.
 */
export function billStatusLabel(status: string | null | undefined): { label: string; cls: string } {
  return isCanonicalStatus(status) ? BILL_STATUS_LABELS[status] : BILL_STATUS_LABELS.introduced
}

/**
 * Coarse grouping for the bills page: has this bill actually advanced, or is it
 * still one of the many thousands that were merely introduced? Most bills never
 * leave committee, so lumping "introduced" together with "passed the House" hides
 * the distinction that matters most to a reader.
 */
export const STAGE_GROUPS = {
  // Still alive: not passed, not voted down. Failed measures get their own
  // group so they don't sit among bills that can still move.
  pending: ['introduced', 'in_committee', 'reported'] as BillStatus[],
  passed: ['passed_chamber', 'passed_both', 'resolving_differences'] as BillStatus[],
  law: ['enacted'] as BillStatus[],
  failed: ['failed'] as BillStatus[],
}

export type StageKey = keyof typeof STAGE_GROUPS

export function statusesForStage(stage: string | null | undefined): BillStatus[] | null {
  if (!stage) return null
  return STAGE_GROUPS[stage as StageKey] ?? null
}

// ── End of a Congress ────────────────────────────────────────────────────────
// A bill that hasn't become law when its Congress ends is dead: it has to be
// reintroduced, with a new number, in the next Congress. The stored status
// keeps the stage it reached ("passed the House" stays true); expiry is worked
// out from the date, so nothing has to be rewritten on Jan 3.

/**
 * The Congress sitting on a date. Since the 20th Amendment each Congress
 * starts Jan 3 of an odd year (the 119th on Jan 3, 2025; the 120th on
 * Jan 3, 2027), so before Jan 3 of an odd year the previous one still sits.
 */
export function congressForDate(d: Date = new Date()): number {
  const y = d.getUTCFullYear()
  const odd = y % 2 === 1
  const startedThisYear = odd && (d.getUTCMonth() > 0 || d.getUTCDate() >= 3)
  const startYear = odd ? (startedThisYear ? y : y - 2) : y - 1
  return (startYear - 1789) / 2 + 1
}

/** Session of the sitting Congress: 1 in its odd (first) year, 2 in its even year. */
export function sessionForDate(d: Date = new Date()): 1 | 2 {
  const y = d.getUTCFullYear()
  return y % 2 === 1 && (d.getUTCMonth() > 0 || d.getUTCDate() >= 3) ? 1 : 2
}

/** Year a Congress ends (on Jan 3): 2027 for the 119th. */
export const congressEndYear = (congress: number) => 1789 + 2 * congress

/** Not law, not voted down, and its Congress has ended. */
export function isExpired(congress: string | number | null | undefined, status: string | null | undefined, now: Date = new Date()): boolean {
  const c = Number(congress)
  if (!Number.isInteger(c) || c <= 0) return false
  if (status === 'enacted' || status === 'failed') return false
  return c < congressForDate(now)
}

export const EXPIRED_CLS = 'bg-gray-100 text-gray-600 border-gray-300'
const EXPIRED_LABEL = { label: 'Expired', cls: EXPIRED_CLS }

/** billStatusLabel, aware that a bill from an ended Congress is dead. */
export function displayStatusLabel(
  status: string | null | undefined, congress: string | number | null | undefined, now: Date = new Date(),
): { label: string; cls: string; expired: boolean } {
  if (isExpired(congress, status, now)) return { ...EXPIRED_LABEL, expired: true }
  return { ...billStatusLabel(status), expired: false }
}

/** Stage tabs on /bills: live stages only count bills from the sitting Congress. */
export const LIVE_STAGES: ReadonlySet<string> = new Set(['pending', 'passed'])
