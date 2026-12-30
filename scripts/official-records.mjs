// Turns the official XML records (GovInfo bill status, House Clerk and
// senate.gov roll calls) into the shape our tables use, with the same rules as
// the nightly syncs. Used by collect-backfill.mjs.
import { decodeXml } from '../lib/api/lda.ts'
import { statusFromHistory } from '../lib/bill-status.ts'
import { senateVoteBillRef } from '../lib/data/senateVoteRef.ts'
import { normalizeMemberPosition, parseLegisNum } from '../lib/data/voteKinds.ts'

/** The elements directly inside `xml`. A bill's record repeats names like <title> and <actions> in nested records. */
function children(xml) {
  const out = []
  let depth = 0, name = '', start = 0
  for (const m of xml.matchAll(/<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:-]+)(?:\s[^>]*?)?(\/?)>/g)) {
    if (!m[2] || m[3]) continue
    if (m[1]) {
      if (--depth === 0) out.push([name, xml.slice(start, m.index)])
    } else if (depth++ === 0) {
      name = m[2]
      start = m.index + m[0].length
    }
  }
  return out
}
const child = (xml, name) => children(xml).find(([n]) => n === name)?.[1] ?? ''
const text = (xml, name) => decodeXml(child(xml, name).replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1'))
const items = (xml, name) => children(child(xml, name)).filter(([n]) => n === 'item').map(([, x]) => x)
/** For the flat roll-call files, where a name is never reused. */
const first = (xml, name) => decodeXml(xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '')

/** A Bill row from a GovInfo BILLSTATUS file, or null if it lacks what a row needs. */
export function parseBill(xml) {
  const bill = child(child(xml, 'billStatus'), 'bill')
  const latest = child(bill, 'latestAction')
  const originChamber = text(bill, 'originChamber')
  // The whole history: a stage reached while the syncs were down may no longer
  // show in the latest action.
  const actions = [...items(bill, 'actions').map(a => text(a, 'text')), text(latest, 'text')]
  let status = statusFromHistory(actions, items(bill, 'laws'), originChamber)
  // "In conference" outranks "passed both", but the differences are settled
  // once a bill goes to the President.
  if (status === 'resolving_differences' && actions.some(a => /^presented to president/i.test(a))) status = 'passed_both'
  const row = {
    congress: text(bill, 'congress'),
    billType: text(bill, 'type').toUpperCase(),
    billNumber: text(bill, 'number'),
    title: text(bill, 'title'),
    introducedDate: text(bill, 'introducedDate'),
    latestActionDate: text(latest, 'actionDate') || null,
    latestActionText: text(latest, 'text') || null,
    status,
    originChamber,
    policyArea: text(child(bill, 'policyArea'), 'name') || null,
    sponsors: items(bill, 'sponsors').map(s => Object.fromEntries(
      ['bioguideId', 'firstName', 'lastName', 'party', 'state'].map(k => [k, text(s, k)]))),
  }
  return row.congress && row.billType && row.billNumber && row.title && row.introducedDate && originChamber ? row : null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const month = name => MONTHS.indexOf(name.slice(0, 3).toLowerCase())
const easternHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' })

/** Eastern wall-clock time as UTC. The Clerk gives no offset, and it changes with daylight saving. */
function easternToUtc(y, mo, d, h, mi) {
  const date = offset => new Date(Date.UTC(y, mo, d, h + offset, mi))
  return Number(easternHour.format(date(4))) === h ? date(4) : date(5)
}

/** A House roll call. `bill` is null when the vote wasn't about one (quorum, adjourning). */
export function parseHouseVote(xml) {
  const day = first(xml, 'action-date').match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/)
  const time = xml.match(/time-etz="(\d{1,2}):(\d{2})"/)
  if (!day || !time) return null
  return {
    chamber: 'House', congress: first(xml, 'congress'), session: parseInt(first(xml, 'session')),
    rollNumber: Number(first(xml, 'rollcall-num')),
    votedAt: easternToUtc(+day[3], month(day[2]), +day[1], +time[1], +time[2]).toISOString(),
    question: first(xml, 'vote-question') || null,
    bill: parseLegisNum(first(xml, 'legis-num')),
    votes: [...xml.matchAll(/<legislator name-id="([^"]+)"[^>]*>[^<]*<\/legislator>\s*<vote>([^<]*)<\/vote>/g)]
      .map(m => ({ bioguideId: m[1], position: normalizeMemberPosition(m[2]) })).filter(v => v.position),
  }
}

/** A Senate roll call. The file has no Bioguide ids; the import matches senators by name and state. */
export function parseSenateVote(xml) {
  const day = first(xml, 'vote_date').match(/^([A-Za-z]+) (\d{1,2}), (\d{4})/)
  if (!day) return null
  return {
    chamber: 'Senate', congress: first(xml, 'congress'), session: Number(first(xml, 'session')),
    rollNumber: Number(first(xml, 'vote_number')),
    votedAt: new Date(Date.UTC(+day[3], month(day[1]), +day[2])).toISOString(),
    question: first(xml, 'question') || null,
    bill: senateVoteBillRef(xml),
    votes: [...xml.matchAll(/<member>([\s\S]*?)<\/member>/g)].map(([, m]) => ({
      lastName: first(m, 'last_name'), firstName: first(m, 'first_name'), state: first(m, 'state'), position: normalizeMemberPosition(first(m, 'vote_cast')),
    })).filter(v => v.position),
  }
}
