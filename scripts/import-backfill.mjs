// Loads the bills and roll calls collected by scripts/collect-backfill.mjs into
// the database in DATABASE_URL. Shows what it would do unless given --write.
//
//   node scripts/import-backfill.mjs <dir>
//   node scripts/import-backfill.mjs <dir> --write
//
// Safe to rerun: bills already up to date and complete roll calls are left alone.
// The only thing it deletes is a vote the official roll call doesn't have, such as
// one credited to a senator's namesake. Page caches are not touched, so load
// before a deploy (which rebuilds every page).
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import pg from 'pg'
import { maxStatus } from '../lib/bill-status.ts'
import { senatorKey, senatorMatcher } from '../lib/data/senateVoteRef.ts'
import { classifyVote } from '../lib/data/voteKinds.ts'
import { nameToAbbr } from '../lib/utils/state-codes.ts'

const [dir, flag] = process.argv.slice(2)
if (!dir || (flag && flag !== '--write') || !process.env.DATABASE_URL) {
  console.error('usage: DATABASE_URL=... node scripts/import-backfill.mjs <dir> [--write]')
  process.exit(1)
}
const write = flag === '--write'
const CHUNK = 200

const read = name => readFileSync(path.join(dir, name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const bills = read('bills.jsonl')
const rolls = read('votes.jsonl')
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`
const code = b => `${b.congress}-${b.billType}${b.billNumber}`

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
try {
  // ── Bills ──
  const { rows } = await db.query(
    `SELECT id, congress, "billType", "billNumber", title, status, "latestActionText", "policyArea",
            to_char("latestActionDate", 'YYYY-MM-DD') AS "latestActionDate"
       FROM "Bill" WHERE congress = ANY($1)`, [[...new Set([...bills, ...rolls].map(b => b.congress))]])
  const stored = new Map(rows.map(r => [code(r), r]))
  const updates = [], adds = []
  let same = 0, newer = 0, moved = 0
  for (const b of bills) {
    const s = stored.get(code(b))
    if (!s) {
      const row = { ...b, id: randomUUID() }
      adds.push(row)
      stored.set(code(b), row)
      continue
    }
    // A sync has run since these files were collected.
    if (s.latestActionDate && (b.latestActionDate ?? '') < s.latestActionDate) { newer++; continue }
    // Never demote, except out of conference: parseBill reads the full history
    // and only says "passed both" of such a bill once it went to the President.
    const settled = s.status === 'resolving_differences' && b.status === 'passed_both'
    // Keep our own subject label where there is no official one.
    const next = { ...b, id: s.id, status: settled ? b.status : maxStatus(s.status, b.status), policyArea: b.policyArea ?? s.policyArea }
    if (['title', 'status', 'latestActionText', 'latestActionDate', 'policyArea'].every(k => next[k] === s[k])) { same++; continue }
    if (next.status !== s.status) moved++
    updates.push({ ...next, official: b.policyArea != null })
    s.title = b.title // classifyVote below reads it
  }

  const COLUMNS = `id text, congress text, "billType" text, "billNumber" text, title text, "introducedDate" timestamp,
    "latestActionDate" timestamp, "latestActionText" text, status text, "originChamber" text, "policyArea" text,
    official boolean, sponsors jsonb`
  if (write) {
    for (let i = 0; i < updates.length; i += CHUNK) {
      await db.query(
        `UPDATE "Bill" b SET title = r.title, "introducedDate" = r."introducedDate", "latestActionDate" = r."latestActionDate",
                "latestActionText" = r."latestActionText", status = r.status, "originChamber" = r."originChamber",
                "policyArea" = r."policyArea",
                "policyAreaSource" = CASE WHEN r.official THEN 'congress' ELSE b."policyAreaSource" END,
                sponsors = CASE WHEN r.sponsors = '[]' THEN b.sponsors ELSE r.sponsors END,
                "updatedAt" = now() AT TIME ZONE 'utc'
           FROM json_to_recordset($1::json) AS r(${COLUMNS}) WHERE b.id = r.id`,
        [JSON.stringify(updates.slice(i, i + CHUNK))])
    }
    for (let i = 0; i < adds.length; i += CHUNK) {
      await db.query(
        `INSERT INTO "Bill" (id, congress, "billType", "billNumber", title, "introducedDate", "latestActionDate",
                "latestActionText", status, "originChamber", "policyArea", "policyAreaSource", sponsors, "updatedAt")
         SELECT id, congress, "billType", "billNumber", title, "introducedDate", "latestActionDate", "latestActionText",
                status, "originChamber", "policyArea", CASE WHEN "policyArea" IS NULL THEN NULL ELSE 'congress' END,
                sponsors, now() AT TIME ZONE 'utc'
           FROM json_to_recordset($1::json) AS r(${COLUMNS})`,
        [JSON.stringify(adds.slice(i, i + CHUNK))])
    }
  }
  console.log(`${write ? 'Updated' : 'Would update'} ${count(updates.length, 'bill')} (${moved} moved to a new stage) and ` +
    `${write ? 'added' : 'add'} ${adds.length}.`)
  console.log(`Left alone: ${same} already up to date, ${newer} synced more recently.`)

  // ── Roll calls ──
  const rollKey = r => [r.chamber, r.congress, r.session, r.rollNumber].join(':')
  const storedVotes = new Map((await db.query(
    `SELECT chamber, congress, session, "rollNumber", array_agg("bioguideId") AS members
       FROM "CongressVote" WHERE congress = ANY($1) GROUP BY 1, 2, 3, 4`, [[...new Set(rolls.map(r => r.congress))]]))
    .rows.map(r => [rollKey(r), r.members]))
  const matchSenator = senatorMatcher((await db.query(
    `SELECT "bioguideId", "firstName", "lastName", state FROM "Representative" WHERE chamber = 'Senate'`))
    .rows.map(s => ({ ...s, state: nameToAbbr(s.state) ?? s.state })))
  const total = { House: 0, Senate: 0, votes: 0, had: 0, noBill: 0, corrected: 0, addedTo: 0, removed: 0 }
  const missingBills = new Set(), unknownSenators = new Set()
  let skippedForSenator = 0
  for (const roll of rolls) {
    if (!roll.bill) { total.noBill++; continue }
    const billCode = code({ congress: roll.congress, ...roll.bill })
    const bill = stored.get(billCode)
    if (!bill) { missingBills.add(billCode); continue }
    let votes = roll.votes.map(v => ({
      id: randomUUID(), position: v.position, bioguideId: v.bioguideId ?? matchSenator(v),
    }))
    const members = storedVotes.get(rollKey(roll))
    // The sync never fills in a senator that a stored roll call left out, so
    // wait for the roster to have them all.
    const unknown = roll.votes.filter((_, i) => !votes[i].bioguideId)
    if (unknown.length) {
      if (members) { total.had++; continue }
      skippedForSenator++
      for (const v of unknown) unknownSenators.add(senatorKey(v))
      continue
    }
    let wrong = []
    if (members) {
      // Stored, but perhaps short, or credited to a senator's namesake.
      const official = new Set(votes.map(v => v.bioguideId))
      wrong = members.filter(m => !official.has(m))
      votes = votes.filter(v => !members.includes(v.bioguideId))
      if (!wrong.length && !votes.length) { total.had++; continue }
      total.corrected++
      total.addedTo += votes.length
      total.removed += wrong.length
    } else {
      total[roll.chamber]++
      total.votes += votes.length
    }
    if (write) {
      await db.query('BEGIN')
      if (wrong.length) {
        await db.query(
          `DELETE FROM "CongressVote" WHERE chamber = $1 AND congress = $2 AND session = $3 AND "rollNumber" = $4
              AND "bioguideId" = ANY($5)`, [roll.chamber, roll.congress, roll.session, roll.rollNumber, wrong])
      }
      await db.query(
        `INSERT INTO "CongressVote" (id, "bioguideId", "billId", position, chamber, "rollNumber", congress, session, "votedAt", question, kind)
         SELECT r.id, r."bioguideId", $2, r.position, $3, $4, $5, $6, $7::text::timestamp, $8, $9
           FROM json_to_recordset($1::json) AS r(id text, "bioguideId" text, position text)
         ON CONFLICT DO NOTHING`,
        [JSON.stringify(votes), bill.id, roll.chamber, roll.rollNumber, roll.congress, roll.session,
          roll.votedAt.replace('Z', ''), roll.question, classifyVote(roll.question, bill.title)])
      await db.query('COMMIT')
    }
  }
  console.log(`${write ? 'Added' : 'Would add'} ${count(total.House + total.Senate, 'roll call')} ` +
    `(${total.House} House, ${total.Senate} Senate; ${total.votes} votes).`)
  console.log(`${write ? 'Corrected' : 'Would correct'} ${total.corrected} stored roll call${total.corrected === 1 ? '' : 's'} ` +
    `(${total.addedTo} votes added, ${total.removed} removed).`)
  console.log(`Left alone: ${total.had} already stored, ${total.noBill} not about a bill.`)
  if (missingBills.size) console.log(`Skipped, bill not found: ${[...missingBills].join(' ')}`)
  if (skippedForSenator) {
    console.log(`Skipped ${count(skippedForSenator, 'Senate roll call')}: not in our roster: ${[...unknownSenators].join(' ')}. ` +
      'Run the representatives sync, then this again.')
  }
} finally {
  await db.end()
}
