/**
 * Layer 1 of plain language: a fixed dictionary from congressional jargon to
 * everyday words, applied mechanically. No AI, no judgement calls: every
 * output keeps the official wording's meaning, only the legal boilerplate
 * and abbreviations change. Reviewed once; extend it here, with a test.
 */

const AGENCY_SHORT: Record<string, string> = {
  'Environmental Protection Agency': 'EPA',
  'Department of Labor': 'Labor Department',
  'Department of Education': 'Education Department',
  'Department of Energy': 'Energy Department',
  'Department of the Interior': 'Interior Department',
  'Department of Health and Human Services': 'Health and Human Services Department',
  'Department of Homeland Security': 'Homeland Security Department',
  'Department of Transportation': 'Transportation Department',
  'Department of the Treasury': 'Treasury Department',
  'Department of Agriculture': 'Agriculture Department',
  'Department of Veterans Affairs': 'Veterans Affairs Department',
  'Department of Commerce': 'Commerce Department',
  'Consumer Financial Protection Bureau': 'CFPB',
  'Securities and Exchange Commission': 'SEC',
  'Federal Communications Commission': 'FCC',
  'Federal Trade Commission': 'FTC',
  'Bureau of Land Management': 'Bureau of Land Management',
  'Internal Revenue Service': 'IRS',
  'Office of the Comptroller of the Currency': 'Comptroller of the Currency',
}

// "Providing for congressional disapproval under chapter 8 of title 5, United
// States Code, of the rule submitted by the <agency> relating to "<rule>"."
const CRA = /^providing for congressional disapproval under chapter 8 of title 5, united states code, of (?:the )?(?:final )?rule (?:submitted|issued|published) by the (.+?) relating to (?:the )?["“](.+?)["”]\.?\s*$/i

// Document-type labels at the end of a rule name, not part of what it is about.
const RULE_SUFFIX = /;\s*(notice of decision|final rule|interim final rule|direct final rule)\s*$/i

export interface CraParts { agency: string; rule: string }

export function parseCra(title: string): CraParts | null {
  const m = title.trim().match(CRA)
  if (!m) return null
  const agencyFull = m[1].trim()
  return { agency: AGENCY_SHORT[agencyFull] ?? agencyFull, rule: m[2].trim().replace(RULE_SUFFIX, '') }
}

/** The title readers see. CRA resolutions become "Cancel an EPA rule: …". */
export function plainTitle(title: string, shortTitle?: string | null): string {
  const cra = parseCra(title)
  if (cra) return `Cancel ${/^[aeiou]/i.test(cra.agency) ? 'an' : 'a'} ${cra.agency} rule: ${cra.rule}`
  return (shortTitle || title).trim().replace(/\.$/, '')
}

/** "a bill" / "a resolution": what the measure is, without H.J.Res. codes. */
export function billKind(billType: string): string {
  const t = billType.toUpperCase()
  return t === 'HR' || t === 'S' ? 'bill' : 'resolution'
}

/**
 * A phrase that reads naturally after "on …" in a sentence:
 *   CRA          → "cancelling an EPA rule on California State Nonroad …"
 *   "To provide …" → "a bill to provide …"
 *   named Act    → "the American Franchise Act"
 */
export function plainReference(title: string, shortTitle: string | null | undefined, billType: string): string {
  const cra = parseCra(title)
  if (cra) return `cancelling ${/^[aeiou]/i.test(cra.agency) ? 'an' : 'a'} ${cra.agency} rule on ${cra.rule}`
  const t = (shortTitle || title).trim().replace(/\.$/, '')
  if (/^to\s/i.test(t)) return `a ${billKind(billType)} ${t[0].toLowerCase()}${t.slice(1)}`
  if (/\bact\b/i.test(t)) return /^the\s/i.test(t) ? t : `the ${t}`
  return `a ${billKind(billType)}: ${t}`
}

/** What a recorded vote was for, in plain words. */
export function plainAction(question: string | null | undefined): string {
  const q = (question ?? '').toLowerCase()
  if (q.includes('concur')) return "to accept the Senate's changes"
  if (q.includes('veto') || q.includes('objections of the president')) return 'to override the veto'
  return 'to pass it'
}

const PARTY: Record<string, string> = { D: 'Democrat', R: 'Republican', I: 'Independent', ID: 'Independent' }
export const partyName = (p: string) => PARTY[p.toUpperCase()] ?? p

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

/** "U.S. Senate · Democrat" / "U.S. House · Georgia's 3rd District · Republican". */
export function plainRole(chamber: 'Senate' | 'House', party: string, stateName: string, district: string | null): string {
  if (chamber === 'Senate') return `U.S. Senate · ${partyName(party)}`
  const where = district == null || district === '0'
    ? `${stateName} (whole state)`
    : `${stateName}'s ${ordinal(Number(district))} District`
  return `U.S. House · ${where} · ${partyName(party)}`
}

/**
 * Layer 2: the first sentence of the official CRS summary, which is written
 * for the public. Input is plain text from plainSummary().
 */
// Abbreviations whose full stop doesn't end a sentence: "e.g.", "U.S.", "H.R.".
// CRS summaries use "(e.g., directly hiring …)" a lot; splitting there left
// readers with a fragment starting ", directly hiring".
const ABBREV = /\b(?:e\.g|i\.e|etc|vs|Inc|Co|Corp|No|Nos|Sec|Secs|Jr|Sr|Dr|Mr|Ms|Mrs|St|Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec)\.|\b[A-Z]\./g
const MASK = '\u0000'

/** Complete sentences in order, plus any trailing fragment that has no full stop. */
export function sentences(text: string): { whole: string[]; rest: string } {
  const masked = text.replace(ABBREV, m => m.replace(/\./g, MASK))
  const whole: string[] = []
  const re = /[^.!?]+[.!?]+["”')\]]*(?=\s|$)/g
  let end = 0, m: RegExpExecArray | null
  while ((m = re.exec(masked))) {
    if (m.index !== end && masked.slice(end, m.index).trim()) break
    whole.push(m[0].trim()); end = m.index + m[0].length
  }
  const unmask = (x: string) => x.split(MASK).join('.')
  return { whole: whole.map(unmask), rest: unmask(masked.slice(end).trim()) }
}

export function firstSentence(text: string, max = 220): string | null {
  const { whole, rest } = sentences(text.trim())
  const s = (whole[0] ?? rest).trim()
  if (!s) return null
  return s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

const STAGE: Record<string, string> = {
  enacted: 'Became law',
  passed_both: 'Passed Congress',
  resolving_differences: 'House and Senate settling differences',
  passed_chamber: 'Passed the House or Senate',
  reported: 'Approved by a committee',
  failed: 'Failed a vote',
  in_committee: 'In committee',
  introduced: 'Introduced',
}
export const plainStage = (status: string) => STAGE[status] ?? 'Updated'
