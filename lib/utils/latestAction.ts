import { committeesFromReferral } from '@/lib/utils/billStages'

/**
 * Congress.gov's "latest action" is often same-day procedural housekeeping —
 * "Motion to reconsider laid on the table Agreed to without objection." — which
 * follows nearly every floor vote and means nothing to most readers. We don't
 * store the full action history (Bill.actions is empty), so instead of hiding
 * it we say what it means.
 */
export const PROCEDURAL_TAIL = /motion to reconsider|laid on the table/i

export function proceduralNote(latestText: string | null | undefined): string | null {
  return latestText && PROCEDURAL_TAIL.test(latestText)
    ? 'A routine formality after a vote: it makes that vote final.'
    : null
}

/** "House Committee on the Judiciary" → "Judiciary"; null for subcommittees etc. */
function committeeCore(name: string): string | null {
  const m = name.match(/^(?:House |Senate )?(?:Permanent )?(?:Select )?Committee on (?:the )?(.+)$/i)
  return m ? m[1].trim() : null
}

function joinList(xs: string[]): string {
  return xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
}

/**
 * Congress.gov's latest action in plain words ("Referred to the House
 * Committee on Financial Services." → "Waiting in the House Financial
 * Services Committee."). Rules only — no AI — covering the phrasings that make
 * up most of the 119th Congress. Returns null for anything else, and callers
 * then show the official text alone; they show it underneath either way, so a
 * reader can check the rewrite.
 */
export function plainAction(text: string | null | undefined): string | null {
  const t = (text ?? '').trim()
  if (!t || PROCEDURAL_TAIL.test(t)) return null // proceduralNote explains these
  let m: RegExpMatchArray | null

  if ((m = t.match(/^Became Public Law No:\s*([\d-]+)/i))) return `Signed into law (Public Law ${m[1]}).`
  if (/^Received in the Senate\.?$/i.test(t)) return 'Passed the House; now in the Senate.'
  if (/^Placed on Senate Legislative Calendar/i.test(t)) return 'On the Senate calendar, waiting for a floor vote.'
  if (/^Placed on the (Union|House) Calendar/i.test(t)) return 'On the House calendar, waiting for a floor vote.'
  if (/^Held at the desk\.?$/i.test(t)) return 'Held at the desk, so it can go to a floor vote without a committee.'
  if (/^(Submitted in the Senate, considered, and agreed to|Resolution agreed to in Senate)/i.test(t)) return 'Adopted by the Senate.'
  if (/^Presented to President/i.test(t)) return 'Passed Congress; sent to the President to sign or veto.'
  if (/^Signed by President/i.test(t)) return 'Signed by the President.'
  // "Subcommittee Hearings Held" (House) / "Committee on X Subcommittee on Y. Hearings held." (Senate)
  if (/hearings held/i.test(t)) return /subcommittee/i.test(t) ? 'A subcommittee held a hearing on it.' : 'A committee held a hearing on it.'
  // "Ordered to be Reported by the Yeas and Nays: 30 - 21." (House) /
  // "Committee on X. Ordered to be reported … favorably." (Senate)
  if (/ordered to be reported/i.test(t) && !/unfavorabl/i.test(t)) {
    const v = t.match(/Yeas and Nays:\s*(\d+)\s*-\s*(\d+)/i)
    return `Approved in committee${v ? ` (${v[1]}–${v[2]})` : ''}, to go to the full chamber.`
  }

  const r = referral(t)
  if (r) {
    const lead = r.passedHouse ? 'Passed the House; waiting in' : 'Waiting in'
    if (r.subcommittee) return `${lead} the ${r.subcommittee}.`
    return r.cores.length === 1
      ? `${lead} the ${r.named(r.cores[0])} Committee.`
      : `${lead} ${r.cores.length} ${r.chamber} committees: ${joinList(r.cores)}.`
  }
  return null
}

/** A referral parsed for both wordings above; null when it isn't one we can name. */
function referral(t: string) {
  if (!/referred to/i.test(t)) return null
  // Senate referrals read "Read twice and referred…" / "Received in the
  // Senate and…"; House ones start "Referred to…". Anything else: no guess.
  const chamber = /senate|^read twice/i.test(t) ? 'Senate' : /^referred to/i.test(t) ? 'House' : null
  const committees = committeesFromReferral(t)
  if (!chamber || committees.length === 0) return null
  const passedHouse = /^Received in the Senate/i.test(t)
  const named = (c: string) => (/^(House|Senate)\b/.test(c) ? c : `${chamber} ${c}`)
  if (committees.length === 1 && /^Subcommittee on /i.test(committees[0])) {
    return { chamber, passedHouse, named, cores: [] as string[], subcommittee: committees[0] }
  }
  const cores = committees.map(committeeCore)
  if (cores.some(c => !c)) return null
  return { chamber, passedHouse, named, cores: cores as string[], subcommittee: null as string | null }
}

/**
 * Short "where" for a bill still in committee, for list rows: "House
 * Judiciary", "3 House committees", "Subcommittee on Health". Null when the
 * latest action isn't a referral we can read (callers show the stage instead).
 */
export function committeeShort(text: string | null | undefined): string | null {
  const r = referral((text ?? '').trim())
  if (!r) return null
  if (r.subcommittee) return r.subcommittee
  return r.cores.length === 1 ? r.named(r.cores[0]) : `${r.cores.length} ${r.chamber} committees`
}
