// Collects what the nightly syncs missed into files, from the official public
// records (GovInfo, House Clerk, senate.gov). No API key, no database and no
// Vercel usage; scripts/import-backfill.mjs loads the files afterwards.
//
//   node scripts/collect-backfill.mjs <dir> <since YYYY-MM-DD>
//
// bills.jsonl: every bill whose record changed on or after <since>, plus every
// bill voted on. votes.jsonl: every roll call since the start of the Congress
// sitting on <since>, so the import can also fill older gaps.
// Each run starts over and takes a few minutes.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { congressForDate, sessionForDate } from '../lib/bill-status.ts'
import { parseBill, parseHouseVote, parseSenateVote } from './official-records.mjs'

const [dir, sinceArg] = process.argv.slice(2)
const since = new Date(`${sinceArg}T00:00:00Z`)
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(sinceArg ?? '') || Number.isNaN(since.getTime())) {
  console.error('usage: node scripts/collect-backfill.mjs <dir> <since YYYY-MM-DD>')
  process.exit(1)
}

const TYPES = ['hr', 's', 'hres', 'sres', 'hjres', 'sjres', 'hconres', 'sconres']
const AT_ONCE = 8
const CLERK_AT_ONCE = 3 // the Clerk's site refuses (403) when asked faster
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failed = []

/** The page's text, or null if it isn't there. The Clerk answers 500 for a roll call that doesn't exist. */
async function get(url, headers = {}) {
  let status
  for (const wait of [0, 2000, 10_000, 45_000]) {
    await sleep(wait)
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) })
      if (res.ok) return await res.text()
      status = res.status
      if (status === 404 || (status === 500 && url.includes('clerk.house.gov'))) return null
    } catch (e) {
      status = e.message
    }
  }
  throw new Error(`${url}: ${status}`)
}

/** `fn` over the list, a few at a time. A failure is reported at the end, not hidden. */
async function each(list, fn, atOnce = AT_ONCE) {
  const queue = [...list]
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (queue.length) {
      const item = queue.shift()
      try { await fn(item) } catch (e) { failed.push(e.message) }
    }
  }))
}

const now = new Date()
const thisCongress = congressForDate(now)
const congresses = []
for (let c = congressForDate(since); c <= thisCongress; c++) congresses.push(c)
const sessions = congresses.flatMap(congress =>
  (congress < thisCongress || sessionForDate(now) === 2 ? [1, 2] : [1])
    .map(session => ({ congress, session, year: 1787 + 2 * congress + session - 1 })))

const rolls = []
async function houseVotes({ year }) {
  const base = 'https://clerk.house.gov/evs'
  const file = n => `${base}/${year}/roll${String(n).padStart(3, '0')}.xml`
  // The Clerk has no list to read, so ask in turn until a whole batch is missing.
  const BATCH = 12
  let found = true
  for (let n = 1, gaps = []; found; n += BATCH) {
    const batch = Array.from({ length: BATCH }, (_, i) => n + i)
    found = false
    const missing = []
    await each(batch, async roll => {
      const xml = await get(file(roll))
      if (xml === null) { missing.push(roll); return }
      found = true
      const vote = parseHouseVote(xml)
      if (!vote) throw new Error(`${file(roll)}: unreadable`)
      rolls.push(vote)
    }, CLERK_AT_ONCE)
    // A number missing below one that exists was not simply "not held yet".
    const last = Math.max(0, ...batch.filter(b => !missing.includes(b)))
    if (found) {
      for (const g of [...gaps, ...missing.filter(m => m < last)]) failed.push(`${file(g)}: missing`)
      gaps = missing.filter(m => m > last)
    }
  }
}

async function senateVotes({ congress, session }) {
  const base = 'https://www.senate.gov/legislative/LIS'
  const menu = await get(`${base}/roll_call_lists/vote_menu_${congress}_${session}.xml`) ?? ''
  const numbers = [...menu.matchAll(/<vote_number>(\d+)<\/vote_number>/g)].map(m => m[1])
  if (!numbers.length && congress < thisCongress) throw new Error(`No Senate votes listed for ${congress}/${session}`)
  await each(numbers, async n => {
    const url = `${base}/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${n.padStart(5, '0')}.xml`
    const vote = parseSenateVote(await get(url) ?? '')
    if (!vote) throw new Error(`${url}: missing or unreadable`)
    rolls.push(vote)
  })
}

const wanted = new Set() // "119/hr/42"
async function changedBills(congress) {
  await each(TYPES, async type => {
    const url = `https://www.govinfo.gov/bulkdata/json/BILLSTATUS/${congress}/${type}`
    const list = await get(url, { accept: 'application/json' })
    if (list === null) {
      // A new Congress has no folder until its first records are published.
      if (congress === thisCongress) { console.log(`No ${congress} ${type} records published yet.`); return }
      throw new Error(`${url}: missing`)
    }
    for (const f of JSON.parse(list).files) {
      const number = f.name.match(/(\d+)\.xml$/)?.[1]
      if (number && new Date(`${f.formattedLastModifiedTime} UTC`) >= since) wanted.add(`${congress}/${type}/${number}`)
    }
  })
}

const run = p => p.catch(e => failed.push(e.message))
await Promise.all([
  (async () => { for (const s of sessions) await run(houseVotes(s)) })(),
  (async () => { for (const s of sessions) await run(senateVotes(s)) })(),
  (async () => { for (const c of congresses) await run(changedBills(c)) })(),
])
console.log(`${rolls.length} roll calls. ${wanted.size} bills changed since ${sinceArg}.`)

for (const r of rolls) if (r.bill) wanted.add(`${r.congress}/${r.bill.billType.toLowerCase()}/${r.bill.billNumber}`)
const bills = []
await each(wanted, async key => {
  const [congress, type, number] = key.split('/')
  const url = `https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${type}/BILLSTATUS-${congress}${type}${number}.xml`
  const bill = parseBill(await get(url) ?? '')
  if (!bill) throw new Error(`${url}: missing or unreadable`)
  bills.push(bill)
})

mkdirSync(dir, { recursive: true })
const save = (name, rows) => writeFileSync(path.join(dir, name), rows.map(r => JSON.stringify(r) + '\n').join(''))
save('bills.jsonl', bills)
save('votes.jsonl', rolls)
console.log(`Saved ${bills.length} bills and ${rolls.length} roll calls to ${dir}.`)
if (failed.length) {
  console.error(`${failed.length} not collected:\n${failed.join('\n')}`)
  process.exitCode = 1
}
