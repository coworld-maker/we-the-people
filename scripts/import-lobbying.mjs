// Loads the names collected by scripts/collect-lobbying.mjs into the database
// in DATABASE_URL. Shows what it would do unless given --write.
//
//   node scripts/import-lobbying.mjs names.jsonl
//   node scripts/import-lobbying.mjs names.jsonl --write
//
// Safe to rerun: a bill the nightly sync has checked since is left alone. Page
// caches are not touched, so load before a deploy (which rebuilds every page).
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'

const [file, flag] = process.argv.slice(2)
if (!file || (flag && flag !== '--write') || !process.env.DATABASE_URL) {
  console.error('usage: DATABASE_URL=... node scripts/import-lobbying.mjs <names.jsonl> [--write]')
  process.exit(1)
}
const write = flag === '--write'
const CHUNK = 100

// The last line for a bill wins.
const byBill = new Map()
for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const b = JSON.parse(line)
  byBill.set(b.id, b)
}
const all = [...byBill.values()]

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const total = { bills: 0, names: 0, incomplete: 0, missing: 0, newer: 0, suspect: 0 }
try {
  for (let i = 0; i < all.length; i += CHUNK) {
    const chunk = all.slice(i, i + CHUNK)
    await db.query('BEGIN')
    try {
      const { rows } = await db.query(
        `SELECT id, "lobbyingFirmCount" AS count,
                to_char("lobbyingCheckedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS checked
           FROM "Bill" WHERE id = ANY($1) FOR UPDATE`, [chunk.map(b => b.id)])
      const stored = new Map(rows.map(r => [r.id, r]))
      const load = chunk.filter(b => {
        const s = stored.get(b.id)
        if (!b.complete) { total.incomplete++; return false }
        if (!s) { total.missing++; return false }
        if (s.checked && s.checked >= b.checkedAt) { total.newer++; return false }
        // Same rule as saveLobbying(): filings don't vanish, so an empty answer
        // for a bill that had several is a failed lookup.
        if (b.registrations.length === 0 && (s.count ?? 0) >= 4) { total.suspect++; return false }
        return true
      })
      const names = load.flatMap(b => b.registrations.map(r => ({ id: randomUUID(), billId: b.id, ...r })))
      total.bills += load.length
      total.names += names.length
      if (write && load.length) {
        await db.query('DELETE FROM "LobbyingRegistration" WHERE "billId" = ANY($1)', [load.map(b => b.id)])
        await db.query(
          `INSERT INTO "LobbyingRegistration"
             (id, "billId", registrant, client, snippet, periods, "latestPeriod", "filingUrl")
           SELECT * FROM json_to_recordset($1::json) AS r(id text, "billId" text, registrant text,
             client text, snippet text, periods int, "latestPeriod" text, "filingUrl" text)`,
          [JSON.stringify(names)])
        await db.query(
          `UPDATE "Bill" b SET "lobbyingFirmCount" = r.count, "lobbyingCountPartial" = false,
                  "lobbyingCheckedAt" = r.checked::timestamp
             FROM json_to_recordset($1::json) AS r(id text, count int, checked text) WHERE b.id = r.id`,
          [JSON.stringify(load.map(b => ({
            id: b.id, count: b.registrations.length, checked: b.checkedAt.replace('Z', ''),
          })))])
      }
      await db.query('COMMIT')
    } catch (e) {
      await db.query('ROLLBACK')
      throw e
    }
  }
  console.log(`${write ? 'Loaded' : 'Would load'} ${total.names} names for ${total.bills} bills.`)
  console.log(`Left alone: ${total.newer} checked more recently, ${total.incomplete} incomplete, ` +
    `${total.suspect} suspiciously empty, ${total.missing} not in the database.`)
} finally {
  await db.end()
}
