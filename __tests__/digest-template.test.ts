import { describe, it, expect } from 'vitest'
import { buildWeeklyDigestHtml, digestSubject, plainSummary, clip, isFillerAction, MIN_PUBLIC_TALLY, type WeeklyDigest } from '@/lib/digest/template'
import { constitutionLineFor, CONSTITUTION_LINES } from '@/lib/data/constitutionLines'

const base: WeeklyDigest = {
  weekOf: 'Dec 7, 2026', greeting: null, placeLabel: 'GA-3', delegationNames: ['A', 'B', 'C'],
  votes: [], numbers: { billsMoved: 149, rollCalls: 10, enacted: 5 },
  becameLaw: [], closest: [], followed: [], question: null, quickLinks: [],
  constitution: CONSTITUTION_LINES[0], unsubUrl: 'https://x/u', unsubLabel: 'Unsubscribe', siteUrl: 'https://x',
}

describe('weekly digest template', () => {
  it('escapes record text', () => {
    const html = buildWeeklyDigestHtml({ ...base, becameLaw: [{ code: 'H.R. 1', title: '<script>x</script>', stage: 'Enacted', action: null, date: null, url: 'https://x/b', coverage: null }] })
    expect(html).not.toContain('<script>x')
    expect(html).toContain('&lt;script&gt;')
  })
  it('says so when the delegation cast no votes, instead of hiding the section', () => {
    expect(buildWeeklyDigestHtml(base)).toContain('No recorded votes on bills this week from A, B, C')
  })
  it('never claims fact-checking and labels news as unverified coverage', () => {
    const html = buildWeeklyDigestHtml(base).toLowerCase()
    expect(html).not.toContain('fact-check')
    expect(html).toContain('not checked or endorsed by us')
  })
  it('stays well under the 102KB Gmail clip at maximum size', () => {
    const vote = { member: 'Sen. Someone Long-Name (D)', sentence: 'Voted Yes to pass', code: 'H.J.Res. 210', title: 'x'.repeat(140), url: 'https://x/b', date: 'Dec 3', sourceUrl: 'https://x/r', tally: { yea: 51, nay: 46 } }
    const bill = { code: 'H.R. 1', title: 'y'.repeat(140), stage: 'Enacted', action: 'z'.repeat(300), date: 'Dec 2', url: 'https://x/b', coverage: { title: 't', source: 's', url: 'https://x/n' } }
    const html = buildWeeklyDigestHtml({
      ...base, votes: Array(10).fill(vote), becameLaw: Array(6).fill(bill), followed: Array(5).fill(bill),
      closest: Array(4).fill({ code: 'H.R. 1', title: 'q'.repeat(140), url: 'https://x', chamber: 'House', what: 'to pass', date: 'Dec 2', yea: 231, nay: 187, coverage: null }),
      question: { code: 'H.R. 2', title: 't', summary: 's'.repeat(360), url: 'https://x#vote', tally: null },
    })
    expect(Buffer.byteLength(html)).toBeLessThan(60_000)
  })
  it('hides filler latest actions', () => {
    expect(isFillerAction('Motion to reconsider laid on the table Agreed to without objection.')).toBe(true)
    expect(isFillerAction('Signed by President.')).toBe(false)
  })
  it('only shows a site tally once it reaches the threshold (enforced by the loader)', () => {
    expect(MIN_PUBLIC_TALLY).toBeGreaterThanOrEqual(25)
  })
})

describe('digestSubject', () => {
  it('personal when the delegation voted', () =>
    expect(digestSubject({ placeLabel: 'GA-3', votes: [{}] as never, followed: [], numbers: base.numbers })).toBe('Your delegation cast 1 vote on bills this week'))
  it('falls back to the week in numbers', () =>
    expect(digestSubject({ placeLabel: null, votes: [], followed: [], numbers: base.numbers })).toBe('149 bills moved in Congress this week'))
})

describe('plainSummary', () => {
  const crs = '<p><strong>Some Act of </strong><strong>2025</strong></p><p>This bill modifies federal permitting&nbsp;processes. It also excludes certain damages.</p><ul><li>one</li></ul>'
  it('drops the title paragraph and tags', () =>
    expect(plainSummary(crs)).toBe('This bill modifies federal permitting processes. It also excludes certain damages. one'))
  it('cuts at a sentence boundary', () =>
    expect(plainSummary(crs, 60)).toBe('This bill modifies federal permitting processes.'))
})

describe('clip / constitution', () => {
  it('clips at a word', () => expect(clip('Providing for congressional disapproval of the rule', 30)).toBe('Providing for congressional…'))
  it('rotates weekly and is stable within a week', () => {
    const a = constitutionLineFor(new Date('2026-12-07T08:00:00Z'))
    expect(constitutionLineFor(new Date('2026-12-07T09:00:00Z'))).toBe(a)
    expect(constitutionLineFor(new Date('2026-12-14T08:00:00Z'))).not.toBe(a)
  })
})
