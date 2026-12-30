import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { startTestDb } from './helpers/test-db'
import { parseBill, parseHouseVote, parseSenateVote } from '../scripts/official-records.mjs'

const action = (date: string, text: string) =>
  `<item><actionDate>${date}</actionDate><text>${text}</text><type>Floor</type></item>`

const billXml = ({ actions, laws = '', latest }: { actions: string; laws?: string; latest: [string, string] }) => `<billStatus>
  <bill><number>42</number><originChamber>House</originChamber><type>HR</type>
  <introducedDate>2026-03-02</introducedDate><congress>119</congress>
  <relatedBills><item><title>Some Other Act</title><latestAction><actionDate>2026-01-01</actionDate><text>Became Public Law No: 119-1.</text></latestAction></item></relatedBills>
  <actions>${actions}</actions>
  <sponsors><item><bioguideId>D000001</bioguideId><fullName>Rep. Doe, Pat [R-TX-1]</fullName><firstName>Pat</firstName><lastName>Doe</lastName><party>R</party><state>TX</state></item></sponsors>
  <cosponsors><item><bioguideId>X000009</bioguideId><firstName>Not</firstName><lastName>Sponsor</lastName></item></cosponsors>
  ${laws}
  <policyArea><name>Science, Technology</name></policyArea>
  <title>Research &amp; Development Act</title>
  <titles><item><title>To amend something</title></item></titles>
  <latestAction><actionDate>${latest[0]}</actionDate><text>${latest[1]}</text></latestAction>
  </bill></billStatus>`

describe('parseBill', () => {
  it('reads the bill itself, not its related bills or cosponsors', () => {
    const latest: [string, string] = ['2026-12-15', 'Referred to the Committee on Science &amp; Technology.']
    expect(parseBill(billXml({ actions: action(...latest), latest }))).toEqual({
      congress: '119', billType: 'HR', billNumber: '42', title: 'Research & Development Act',
      introducedDate: '2026-03-02', latestActionDate: '2026-12-15',
      latestActionText: 'Referred to the Committee on Science & Technology.',
      status: 'in_committee', originChamber: 'House', policyArea: 'Science, Technology',
      sponsors: [{ bioguideId: 'D000001', firstName: 'Pat', lastName: 'Doe', party: 'R', state: 'TX' }],
    })
  })

  it('keeps a stage reached while the syncs were down, whatever the latest action says', () => {
    const calendar = 'Read twice. Placed on Senate Legislative Calendar under General Orders.'
    const actions = action('2026-12-16', calendar)
      + action('2026-12-14', 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 300 - 100.')
    expect(parseBill(billXml({ actions, latest: ['2026-12-16', calendar] }))?.status).toBe('passed_chamber')
  })

  it('does not leave a bill sent to the President in conference', () => {
    const latest: [string, string] = ['2026-12-18', 'Presented to President.']
    const actions = action(...latest)
      + action('2026-12-16', 'Resolving differences -- Senate actions: Senate agreed to the House amendment to S. 432 by Unanimous Consent.')
    expect(parseBill(billXml({ actions, latest }))?.status).toBe('passed_both')
    expect(parseBill(billXml({ actions: action('2026-12-23', 'Signed by President.') + actions, latest }))?.status).toBe('enacted')
  })

  it("does not believe another bill's public law", () => {
    const laws = '<laws><item><type>Public Law</type><number>119-120</number></item></laws>'
    const latest: [string, string] = ['2026-03-02', 'Referred to the House Committee on Rules.']
    expect(parseBill(billXml({ actions: action(...latest), latest, laws }))?.status).toBe('in_committee')
  })

  it('refuses a record with no introduction date', () => {
    const xml = billXml({ actions: '', latest: ['2026-03-02', 'x'] })
    expect(parseBill(xml.replace(/<introducedDate>.*<\/introducedDate>/, ''))).toBeNull()
  })
})

const houseXml = (legis: string, date = '11-Dec-2026', time = '10:53') => `<rollcall-vote><vote-metadata><congress>119</congress><session>2nd</session>
  <rollcall-num>356</rollcall-num><legis-num>${legis}</legis-num><vote-question>On Passage</vote-question>
  <action-date>${date}</action-date><action-time time-etz="${time}">x</action-time></vote-metadata><vote-data>
  <recorded-vote><legislator name-id="A000370" sort-field="Adams" party="D">Adams</legislator><vote>Yea</vote></recorded-vote>
  <recorded-vote><legislator name-id="A000055" sort-field="Aderholt" party="R">Aderholt</legislator><vote>No</vote></recorded-vote>
  <recorded-vote><legislator name-id="A000371" sort-field="Aguilar" party="D">Aguilar</legislator><vote>Not Voting</vote></recorded-vote>
  </vote-data></rollcall-vote>`

const senateXml = (last = 'Lujan') => `<roll_call_vote><congress>119</congress><session>2</session><vote_number>306</vote_number>
  <vote_date>December 20, 2026,  03:17 AM</vote_date><question>On Passage of the Bill</question>
  <document><document_type>H.R.</document_type><document_number>42</document_number></document>
  <members><member><last_name>${last}</last_name><first_name>Ben</first_name><state>NM</state><vote_cast>Yea</vote_cast></member></members></roll_call_vote>`

describe('roll calls', () => {
  it('reads a House vote, with Eastern time turned into UTC', () => {
    expect(parseHouseVote(houseXml('H R 42'))).toEqual({
      chamber: 'House', congress: '119', session: 2, rollNumber: 356, votedAt: '2026-12-11T15:53:00.000Z',
      question: 'On Passage', bill: { billType: 'HR', billNumber: '42' },
      votes: [
        { bioguideId: 'A000370', position: 'yea' }, { bioguideId: 'A000055', position: 'nay' },
        { bioguideId: 'A000371', position: 'not_voting' },
      ],
    })
    expect(parseHouseVote(houseXml('H R 42', '14-Jul-2026', '23:30'))?.votedAt).toBe('2026-07-15T03:30:00.000Z')
  })

  it('has no bill for a vote to adjourn', () => {
    expect(parseHouseVote(houseXml('ADJOURN'))?.bill).toBeNull()
  })

  it('reads a Senate vote on its calendar day, as the sync stores it', () => {
    expect(parseSenateVote(senateXml())).toEqual({
      chamber: 'Senate', congress: '119', session: 2, rollNumber: 306, votedAt: '2026-12-20T00:00:00.000Z',
      question: 'On Passage of the Bill', bill: { billType: 'HR', billNumber: '42' },
      votes: [{ lastName: 'Lujan', firstName: 'Ben', state: 'NM', position: 'yea' }],
    })
  })
})

describe('import-backfill.mjs', () => {
  const ROOT = path.resolve(__dirname, '..')
  let testDb: Awaited<ReturnType<typeof startTestDb>>
  let url: string
  let dir: string

  beforeAll(async () => {
    testDb = await startTestDb()
    const { host, port } = (globalThis as any).pool.options
    url = `postgresql://postgres@${host}:${port}/postgres`
    dir = mkdtempSync(path.join(tmpdir(), 'du-backfill-'))
  }, 60_000)
  afterAll(async () => {
    await testDb?.stop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  const q = async (sql: string) => (await testDb.db.query<any>(sql)).rows
  const bill = (over = {}) => ({
    congress: '119', billType: 'HR', billNumber: '42', title: 'New title', introducedDate: '2026-03-02',
    latestActionDate: '2026-12-15', latestActionText: 'Passed House', status: 'passed_chamber', originChamber: 'House',
    policyArea: null, sponsors: [], ...over,
  })
  const files = (bills: object[], votes: object[]) => {
    writeFileSync(path.join(dir, 'bills.jsonl'), bills.map(b => JSON.stringify(b)).join('\n'))
    writeFileSync(path.join(dir, 'votes.jsonl'), votes.map(v => JSON.stringify(v)).join('\n'))
  }
  // Not execFileSync: the database runs in this process and has to answer.
  const load = async (...flags: string[]) => {
    const { stdout } = await promisify(execFile)(process.execPath, ['scripts/import-backfill.mjs', dir, ...flags],
      { cwd: ROOT, env: { ...process.env, DATABASE_URL: url } })
    return stdout
  }

  beforeEach(async () => {
    await testDb.db.exec(`
      DELETE FROM "CongressVote"; DELETE FROM "Bill"; DELETE FROM "Representative";
      INSERT INTO "Bill" (id, congress, "billType", "billNumber", title, "shortTitle", summary, "introducedDate",
          "latestActionDate", "latestActionText", status, "originChamber", "policyArea", "policyAreaSource", sponsors, "lobbyingFirmCount", "updatedAt")
        VALUES ('b42', '119', 'HR', '42', 'Old title', 'Kept Name', 'Kept summary', '2026-03-02',
          '2026-12-01', 'Old', 'in_committee', 'House', 'Health', 'ai', '[]', 7, '2026-12-13');`)
  })

  it('writes nothing without --write', async () => {
    files([bill(), bill({ billNumber: '43' })], [])
    expect(await load()).toMatch(/Would update 1 bill.*add 1/s)
    expect(await q('SELECT title FROM "Bill"')).toEqual([{ title: 'Old title' }])
  })

  it('updates and adds bills, keeping what the official record does not have', async () => {
    files([bill(), bill({ billNumber: '43', policyArea: 'Energy' })], [])
    await load('--write')
    const [old, added] = await q('SELECT * FROM "Bill" ORDER BY "billNumber"')
    expect(old).toMatchObject({
      id: 'b42', title: 'New title', status: 'passed_chamber', latestActionText: 'Passed House', shortTitle: 'Kept Name',
      summary: 'Kept summary', policyArea: 'Health', policyAreaSource: 'ai', lobbyingFirmCount: 7,
    })
    expect(old.updatedAt.getTime()).toBeGreaterThan(Date.parse('2026-12-14'))
    expect(added).toMatchObject({ billNumber: '43', policyArea: 'Energy', policyAreaSource: 'congress', subjects: [] })
  })

  it('never moves a bill back a stage, or over a newer action', async () => {
    await testDb.db.exec(`UPDATE "Bill" SET status = 'enacted'`)
    files([bill()], [])
    await load('--write')
    expect(await q('SELECT status, title FROM "Bill"')).toEqual([{ status: 'enacted', title: 'New title' }])

    // Except out of conference: the full record shows it went to the President.
    await testDb.db.exec(`UPDATE "Bill" SET status = 'resolving_differences'`)
    files([bill({ status: 'passed_both' })], [])
    await load('--write')
    expect(await q('SELECT status FROM "Bill"')).toEqual([{ status: 'passed_both' }])

    await testDb.db.exec(`UPDATE "Bill" SET "latestActionDate" = '2027-01-02', title = 'Synced since'`)
    await load('--write')
    expect(await q('SELECT title FROM "Bill"')).toEqual([{ title: 'Synced since' }])
  })

  it('moves a stored Senate vote to the senator who cast it, and completes a short roll call', async () => {
    await testDb.db.exec(`
      INSERT INTO "Representative" (id, "bioguideId", "firstName", "lastName", "fullName", party, state, chamber, "termStart", committees, "updatedAt") VALUES
        ('r1', 'G000359', 'Lindsey', 'Graham', 'Lindsey Graham', 'R', 'South Carolina', 'Senate', now(), '{}', now()),
        ('r2', 'G000608', 'Darline', 'Graham', 'Darline Graham', 'R', 'South Carolina', 'Senate', now(), '{}', now());
      INSERT INTO "CongressVote" (id, "bioguideId", "billId", position, chamber, "rollNumber", congress, session) VALUES
        ('v1', 'G000359', 'b42', 'yea', 'Senate', 306, '119', 2),
        ('v2', 'A000370', 'b42', 'yea', 'House', 356, '119', 2)`)
    files([], [
      { ...parseSenateVote(senateXml())!, votes: [{ lastName: 'Graham', firstName: 'Darline', state: 'SC', position: 'yea' }] },
      parseHouseVote(houseXml('H R 42'))!,
    ])
    expect(await load()).toContain('Would correct 2 stored roll calls (3 votes added, 1 removed)')
    expect(await q('SELECT id FROM "CongressVote"')).toHaveLength(2)
    await load('--write')
    expect(await q('SELECT "bioguideId" FROM "CongressVote" ORDER BY 1')).toEqual(
      ['A000055', 'A000370', 'A000371', 'G000608'].map(bioguideId => ({ bioguideId })))
    expect(await load()).toContain('Would correct 0 stored roll calls')
  })

  it('loads missing roll calls once and leaves complete ones alone', async () => {
    await testDb.db.exec(`INSERT INTO "CongressVote" (id, "bioguideId", "billId", position, chamber, "rollNumber", congress, session)
      VALUES ('v1', 'A000370', 'b42', 'nay', 'House', 355, '119', 2), ('v2', 'A000055', 'b42', 'nay', 'House', 355, '119', 2),
        ('v3', 'A000371', 'b42', 'nay', 'House', 355, '119', 2)`)
    const vote = parseHouseVote(houseXml('H R 42'))!
    files([], [vote, { ...vote, rollNumber: 355 }, parseHouseVote(houseXml('ADJOURN'))!, { ...vote, rollNumber: 357, bill: { billType: 'HR', billNumber: '999' } }])
    expect(await load('--write')).toContain('HR999')
    await load('--write')
    const rows = await q('SELECT "rollNumber", position, kind, "votedAt"::text, "billId" FROM "CongressVote" ORDER BY "rollNumber", position')
    expect(rows).toHaveLength(6)
    expect(rows.slice(0, 3).map(r => r.position)).toEqual(['nay', 'nay', 'nay'])
    expect(rows[5]).toMatchObject({ rollNumber: 356, position: 'yea', kind: 'passage', billId: 'b42', votedAt: '2026-12-11 15:53:00' })
  })

  it('attaches a vote to a bill added in the same run', async () => {
    files([bill({ billNumber: '43' })], [{ ...parseHouseVote(houseXml('H R 43'))! }])
    expect(await load()).toMatch(/Would add 1 roll call/)
    await load('--write')
    expect(await q('SELECT DISTINCT b."billNumber" FROM "CongressVote" v JOIN "Bill" b ON b.id = v."billId"')).toEqual([{ billNumber: '43' }])
  })

  it('skips a Senate roll call while one of its senators is missing from our roster', async () => {
    files([], [parseSenateVote(senateXml())!])
    expect(await load('--write')).toContain('LUJAN_NM')
    expect(await q('SELECT id FROM "CongressVote"')).toEqual([])

    await testDb.db.exec(`INSERT INTO "Representative" (id, "bioguideId", "firstName", "lastName", "fullName", party, state, chamber, "termStart", committees, "updatedAt")
      VALUES ('r1', 'L000570', 'Ben', 'Luján', 'Ben Luján', 'D', 'New Mexico', 'Senate', now(), '{}', now())`)
    await load('--write')
    expect(await q('SELECT "bioguideId", position FROM "CongressVote"')).toEqual([{ bioguideId: 'L000570', position: 'yea' }])
  })
})
