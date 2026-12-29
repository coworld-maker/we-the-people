// Collects the named lobbying registrations for a list of bills into a file,
// from the public Lobbying Disclosure Act API. No password, no database and no
// Vercel usage; scripts/import-lobbying.mjs loads the file afterwards.
//
//   node scripts/collect-lobbying.mjs bills.json names.jsonl
//
// bills.json: [{ id, congress, billType, billNumber, title, shortTitle, count, partial }]
// Safe to stop and rerun: bills already in the output are skipped. Bills with
// four or more registrations go first, so a partial run is still useful.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { getLobbyingRegistrations } from '../lib/api/lda.ts'

const [billsFile, outFile, limitArg] = process.argv.slice(2)
if (!billsFile || !outFile) {
  console.error('usage: node scripts/collect-lobbying.mjs <bills.json> <names.jsonl> [limit]')
  process.exit(1)
}

// The API allows 15 requests a minute without a key.
const DELAY_MS = 4200
const RETRY_WAIT_MS = 60_000
// H.R. 1 needs ~360 pages; nothing here has a time limit, so read them all.
const MAX_PAGES = 1000

const sleep = ms => new Promise(r => setTimeout(r, ms))
const done = new Set(
  existsSync(outFile)
    ? readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).id)
    : [],
)
const tier = b => (b.count < 4 ? 2 : b.partial ? 1 : 0)
const todo = JSON.parse(readFileSync(billsFile, 'utf8'))
  .filter(b => !done.has(b.id))
  .sort((a, b) => tier(a) - tier(b) || b.count - a.count)
  .slice(0, Number(limitArg) || undefined)
console.log(`${done.size} already collected, ${todo.length} to go`)

let ok = 0
let failed = 0
for (const [i, b] of todo.entries()) {
  let r = null
  for (let attempt = 0; attempt < 3 && !r; attempt++) {
    if (attempt) await sleep(RETRY_WAIT_MS)
    r = await getLobbyingRegistrations(b.billType, b.billNumber, b.congress, [b.title, b.shortTitle],
      { maxPages: MAX_PAGES, pageDelayMs: DELAY_MS })
    await sleep(DELAY_MS)
  }
  // Not written, so the next run tries it again. Never recorded as "none".
  if (!r) { failed++; console.log(`could not check ${b.billType} ${b.billNumber}`); continue }
  appendFileSync(outFile, JSON.stringify({
    id: b.id, congress: b.congress, billType: b.billType, billNumber: b.billNumber,
    checkedAt: new Date().toISOString(), complete: r.complete, registrations: r.registrations,
  }) + '\n')
  ok++
  if (ok <= 5 || ok % 25 === 0) {
    console.log(`${new Date().toISOString()} ${i + 1}/${todo.length} ${b.billType} ${b.billNumber}: ${r.registrations.length} (was ${b.count})`)
  }
}
console.log(`Finished: ${ok} collected, ${failed} could not be checked`)
