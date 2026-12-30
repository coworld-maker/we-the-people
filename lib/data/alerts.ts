/**
 * The daily alerts in the bell (POST /api/cron/alerts): a bill someone follows
 * reached a real milestone, or their senators or House member voted on passage.
 *
 * Safe to run any number of times. Each alert has a dedupeKey and the database
 * allows one per person per key; only recent events count, so a run after an
 * outage doesn't send weeks of old news.
 */
import prisma from '@/lib/prisma'
import { congressForDate, isFailedAction, statusRank } from '@/lib/bill-status'
import { delegationFrom, rostersFor } from '@/lib/data/delegation'
import { currentDistrict } from '@/lib/data/digestSignup'
import { formatBillCode, voteDay, voteSentence } from '@/lib/data/repVotes'
import { normalizeMemberPosition, ON_THE_BILL } from '@/lib/data/voteKinds'
import { plainTitle } from '@/lib/digest/plainLanguage'
import { clip } from '@/lib/digest/template'
import { EncryptionService } from '@/lib/security/encryption'
import { calendarDate } from '@/lib/utils/calendarDate'

const DAY = 86_400_000
/** Congress.gov often posts an action days after it happened. */
const BILL_WINDOW = 7 * DAY
/** Votes sync nightly, so this leaves room for one or two missed runs. */
const VOTE_WINDOW = 3 * DAY
const BATCH = 1000

interface Alert {
  userId: string
  type: 'bill_status' | 'rep_vote'
  title: string
  message: string
  billId: string
  dedupeKey: string
}

export interface AlertRun {
  dryRun: boolean
  billAlerts: number
  voteAlerts: number
  /** People whose stored ZIP couldn't be decrypted. They get no vote alerts until they enter it again. */
  unreadableZips: number
  /** Dry run only: each alert's text and how many people would get it. */
  preview?: Array<{ title: string; message: string; people: number }>
}

const BILL_FIELDS = { id: true, billType: true, billNumber: true, title: true, shortTitle: true } as const
const billName = (b: { title: string; shortTitle: string | null }) => clip(plainTitle(b.title, b.shortTitle), 120)

const BLOCKED = '+failed'

/**
 * Where a bill stands, for BillFollow.seenStatus. A bill that passed one
 * chamber keeps that status when the other votes it down (see BILL_STATUSES),
 * so the failure is noted beside it: 'passed_chamber+failed'.
 */
export function billStage(b: { status: string; latestActionText: string | null }): string {
  const blocked = b.status !== 'enacted' && statusRank(b.status) >= statusRank('passed_chamber') && isFailedAction(b.latestActionText)
  return blocked ? b.status + BLOCKED : b.status
}

/** The status to announce to someone who last knew `seen`, or null if nothing moved forward. */
function newStatus(stage: string, seen: string): string | null {
  if (stage.endsWith(BLOCKED) && !seen.endsWith(BLOCKED)) return 'failed'
  const status = stage.replace(BLOCKED, '')
  // A lower rank is a corrected record, not something that happened.
  return statusRank(status) > statusRank(seen.replace(BLOCKED, '')) ? status : null
}

/** What to say about a bill that reached this status, or null for minor steps. */
function milestone(status: string, b: { billType: string; originChamber: string }): string | null {
  const passed = /CONRES$|^[HS]RES$/i.test(b.billType) ? 'was adopted by' : 'passed'
  switch (status) {
    case 'passed_chamber': return `${passed} the ${b.originChamber === 'Senate' ? 'Senate' : 'House'}`
    case 'passed_both': return `${passed} both the House and Senate`
    case 'enacted': return 'became law'
    // The status also covers failed cloture and tabled measures, not only lost passage votes.
    case 'failed': return 'failed a vote or was set aside'
    default: return null
  }
}

async function billAlerts(now: Date) {
  const follows = await prisma.billFollow.findMany({
    select: {
      id: true, userId: true, seenStatus: true,
      bill: { select: { ...BILL_FIELDS, status: true, originChamber: true, latestActionDate: true, latestActionText: true } },
    },
  })
  const alerts: Alert[] = []
  const seen = new Map<string, string[]>() // stage → follows to mark as knowing it
  for (const { id, userId, seenStatus, bill } of follows) {
    const stage = billStage(bill)
    if (seenStatus === stage) continue
    seen.set(stage, [...(seen.get(stage) ?? []), id])

    const status = seenStatus === null ? null : newStatus(stage, seenStatus)
    const what = status && milestone(status, bill)
    const recent = !!bill.latestActionDate && now.getTime() - bill.latestActionDate.getTime() <= BILL_WINDOW
    if (!what || !recent) continue
    alerts.push({
      userId, type: 'bill_status', billId: bill.id,
      // A bill can fail in one chamber, pass on a second try, then fail in the other.
      dedupeKey: `bill:${bill.id}:${status === 'failed' ? stage : status}`,
      title: `${formatBillCode(bill.billType, bill.billNumber)} ${what}`,
      // The latest action can be a later, procedural step, so it is quoted as
      // the record's own words and date rather than given as the milestone's.
      message: [
        billName(bill),
        bill.latestActionText && `Latest action, ${calendarDate(bill.latestActionDate)}: “${clip(bill.latestActionText, 160)}”`,
      ].filter(Boolean).join(' · '),
    })
  }
  return { alerts, seen }
}

/** User.alertPlace: 'GA-5', or 'GA' when the ZIP spans districts and none was picked. */
export const alertPlace = (state: string, district: string | null) => (district ? `${state}-${district}` : state)
export function readAlertPlace(place: string): { state: string; district: string | null } {
  const [state, district = null] = place.split('-')
  return { state, district }
}

/**
 * The Congress our House roster belongs to. Every new House has first-year
 * members, so until some appear the roster is still the last Congress's, and
 * its district numbers must not be matched with the new map.
 */
async function rosterCongress(): Promise<number | null> {
  const { _max } = await prisma.representative.aggregate({
    where: { chamber: 'House', currentTerm: true }, _max: { firstYearInChamber: true },
  })
  const year = _max.firstYearInChamber
  return year ? congressForDate(new Date(Date.UTC(year, 5, 1))) : null
}

async function voteAlerts(now: Date) {
  const rows = await prisma.congressVote.findMany({
    where: { ...ON_THE_BILL, rollNumber: { not: null }, votedAt: { gte: new Date(now.getTime() - VOTE_WINDOW) } },
    select: {
      bioguideId: true, position: true, votedAt: true, chamber: true, congress: true, session: true,
      rollNumber: true, question: true, bill: { select: BILL_FIELDS },
    },
  })
  if (rows.length === 0) return { alerts: [], unreadableZips: 0 }

  // One entry per roll call, with each member's vote on it.
  const rolls = new Map<string, { row: (typeof rows)[number]; votes: Map<string, (typeof rows)[number]> }>()
  for (const r of rows) {
    const key = ['vote', r.chamber, r.congress, r.session, r.rollNumber].join(':').toLowerCase()
    const roll = rolls.get(key) ?? { row: r, votes: new Map() }
    roll.votes.set(r.bioguideId, r)
    rolls.set(key, roll)
  }

  const users = await prisma.user.findMany({
    // Only people who saved a ZIP. User.state isn't where someone lives: it is
    // whichever state they last clicked on a map.
    where: { alertPlace: { not: null }, zipCodeEncrypted: { not: null }, zipCodeIv: { not: null }, zipCodeTag: { not: null } },
    select: { id: true, alertPlace: true, zipCodeEncrypted: true, zipCodeIv: true, zipCodeTag: true },
  })
  const rosters = await rostersFor(users.map(u => readAlertPlace(u.alertPlace!).state))
  const houseCongress = await rosterCongress()

  let unreadableZips = 0
  const alerts: Alert[] = []
  for (const u of users) {
    let zip: string
    try {
      zip = EncryptionService.decrypt({ encrypted: u.zipCodeEncrypted!, iv: u.zipCodeIv!, tag: u.zipCodeTag! })
    } catch {
      unreadableZips++
      continue
    }
    const { state, district } = readAlertPlace(u.alertPlace!)

    for (const [dedupeKey, { row, votes }] of rolls) {
      const house = row.chamber?.toLowerCase() === 'house'
      // District lines and members both change with a new Congress, so a House
      // vote only counts when the map and the roster are from the vote's own.
      const congress = Number(row.congress)
      if (house && congress !== houseCongress) continue
      const members = delegationFrom(rosters.get(state) ?? [], house ? currentDistrict(zip, state, district, congress) : null)
        // A House member who moves to the Senate keeps their id and old votes.
        .filter(m => (m.chamber === 'House') === house)
      const said = members.flatMap(m => {
        const position = normalizeMemberPosition(votes.get(m.bioguideId)?.position)
        if (!position) return []
        const words = voteSentence(position, row.question).replace("Didn't", 'didn’t').replace("Senate's", 'Senate’s')
        return `${m.fullName} ${words[0].toLowerCase()}${words.slice(1)}`
      })
      if (said.length === 0) continue
      const who = house ? 'representative' : said.length > 1 ? 'senators' : 'senator'
      alerts.push({
        userId: u.id, type: 'rep_vote', billId: row.bill.id, dedupeKey,
        title: `How your ${who} voted on ${formatBillCode(row.bill.billType, row.bill.billNumber)}`,
        message: `${said.join('; ')} · ${voteDay(row.votedAt, row.chamber)} · ${billName(row.bill)}`,
      })
    }
  }
  return { alerts, unreadableZips }
}

/** The alerts nobody has sent yet, so a dry run counts what a real run would write. */
async function unsent(alerts: Alert[]): Promise<Alert[]> {
  if (alerts.length === 0) return []
  const sent = await prisma.notification.findMany({
    where: { dedupeKey: { in: [...new Set(alerts.map(a => a.dedupeKey))] } },
    select: { userId: true, dedupeKey: true },
  })
  const keys = new Set(sent.map(s => `${s.userId} ${s.dedupeKey}`))
  return alerts.filter(a => !keys.has(`${a.userId} ${a.dedupeKey}`))
}

async function write(alerts: Alert[]): Promise<number> {
  let written = 0
  for (let i = 0; i < alerts.length; i += BATCH) {
    // skipDuplicates: if two runs overlap, the database keeps the first.
    written += (await prisma.notification.createMany({ data: alerts.slice(i, i + BATCH), skipDuplicates: true })).count
  }
  return written
}

function previewOf(alerts: Alert[]) {
  const out = new Map<string, { title: string; message: string; people: number }>()
  for (const { title, message } of alerts) {
    const line = out.get(title + message) ?? { title, message, people: 0 }
    line.people++
    out.set(title + message, line)
  }
  return [...out.values()]
}

export async function runAlerts({ now = new Date(), dryRun = false }: { now?: Date; dryRun?: boolean } = {}): Promise<AlertRun> {
  const reps = await voteAlerts(now)
  const bills = await billAlerts(now)
  const votes = await unsent(reps.alerts)
  const moves = await unsent(bills.alerts)
  const { unreadableZips } = reps
  if (dryRun) {
    return {
      dryRun, billAlerts: moves.length, voteAlerts: votes.length, unreadableZips,
      preview: previewOf([...moves, ...votes]),
    }
  }

  // Votes first: the bell shows the newest on top, and a day with a dozen votes
  // shouldn't bury news about a bill the person chose to follow.
  const voteCount = await write(votes)
  const billCount = await write(moves)
  // Only after the alerts are saved: stopping in between repeats work next time
  // instead of losing an alert.
  for (const [seenStatus, ids] of bills.seen) {
    await prisma.billFollow.updateMany({ where: { id: { in: ids } }, data: { seenStatus } })
  }
  return { dryRun, billAlerts: billCount, voteAlerts: voteCount, unreadableZips }
}
