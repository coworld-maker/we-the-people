import { describe, it, expect } from 'vitest'
import { buildWeeklyDigestHtml, digestSubject, digestPreheader, plainSummary, clip, isFillerAction, MIN_PUBLIC_TALLY, type WeeklyDigest, type DigestMember } from '@/lib/digest/template'

const member = (name: string, n: number): DigestMember => ({
  name, role: 'Senator · D', photo: 'https://x/p.jpg', initials: 'AB', moreVotes: 0, recordUrl: 'https://x/s',
  votes: Array.from({ length: n }, () => ({ choice: 'Yes', what: 'to pass', code: 'H.R. 1', title: 'Some Act', url: 'https://x/b', date: 'Dec 3', sourceUrl: 'https://x/r' })),
})
const base: WeeklyDigest = {
  weekOf: 'Dec 7, 2026', greeting: null, placeLabel: 'GA-3',
  members: [member('Jon Ossoff', 2), member('Raphael G. Warnock', 0)],
  numbers: { billsMoved: 149, rollCalls: 10, enacted: 5 },
  closest: [{ code: 'H.J.Res. 210', title: 't', url: 'https://x', chamber: 'Senate', what: 'to adopt', date: 'Dec 3', yea: 51, nay: 46, coverage: null }],
  followed: [], question: null, links: [], unsubUrl: 'https://x/u', unsubLabel: 'Unsubscribe',
}

describe('weekly digest template', () => {
  it('leads with data: delegation vote count, closest margin, laws', () => {
    const html = buildWeeklyDigestHtml(base)
    const hero = html.indexOf('votes by your delegation')
    expect(hero).toBeGreaterThan(0)
    expect(hero).toBeLessThan(html.indexOf('Your delegation · GA-3'))
    expect(html).toContain('51–46')
    expect(html).toContain('Closest vote of the week: the Senate split 51–46 on <a')
    expect(html).toContain('H.J.Res.&nbsp;210</a>.')
  })
  it('counts and links votes beyond the cap instead of hiding them', () => {
    const d = { ...base, members: [{ ...member('Brian Jack', 5), moreVotes: 2 }] }
    expect(buildWeeklyDigestHtml(d)).toContain('+2 more votes this week on the full record')
    expect(digestSubject(d)).toContain('cast 7 votes')
  })
  it('says so when a member cast no votes', () =>
    expect(buildWeeklyDigestHtml(base)).toContain('No recorded votes on bills this week.'))
  it('escapes record text', () => {
    const html = buildWeeklyDigestHtml({ ...base, members: [{ ...member('<b>x</b>', 0) }] })
    expect(html).not.toContain('<b>x</b>')
  })
  it('never claims fact-checking; labels news as outside coverage', () => {
    const html = buildWeeklyDigestHtml(base).toLowerCase()
    expect(html).not.toContain('fact-check')
    expect(html).toContain('not checked or endorsed by us')
  })
  it('stays small at maximum size (Gmail clips at 102KB)', () => {
    const html = buildWeeklyDigestHtml({
      ...base, members: [member('A', 5), member('B', 5), member('C', 5)],
      closest: Array(3).fill({ ...base.closest[0], title: 'q'.repeat(140) }),
      followed: Array(5).fill({ code: 'H.R. 1', title: 'y'.repeat(140), stage: 'Enacted', action: 'z'.repeat(300), date: 'Dec 2', url: 'https://x', coverage: null }),
      question: { code: 'H.R. 2', title: 't', summary: 's'.repeat(360), url: 'https://x#vote', tally: null },
    })
    expect(Buffer.byteLength(html)).toBeLessThan(40_000)
  })
  it('hides filler latest actions', () => {
    expect(isFillerAction('Motion to reconsider laid on the table Agreed to without objection.')).toBe(true)
    expect(isFillerAction('Signed by President.')).toBe(false)
  })
  it('site tally threshold', () => expect(MIN_PUBLIC_TALLY).toBeGreaterThanOrEqual(25))
})

describe('subject and preheader lead with numbers', () => {
  it('subject', () => expect(digestSubject(base)).toBe('Your delegation cast 2 votes this week · closest was 51–46'))
  it('no delegation → week in numbers', () =>
    expect(digestSubject({ ...base, placeLabel: null, members: [], closest: [] })).toBe('149 bills moved in Congress this week'))
  it('preheader', () => expect(digestPreheader(base)).toBe('Ossoff, Warnock: 2 votes on bills · Closest: 51–46 in the Senate · 5 new laws'))
})

describe('plainSummary / clip', () => {
  const crs = '<p><strong>Some Act of </strong><strong>2025</strong></p><p>This bill modifies federal permitting&nbsp;processes. It also excludes certain damages.</p><ul><li>one</li></ul>'
  it('drops the title paragraph and tags', () =>
    expect(plainSummary(crs)).toBe('This bill modifies federal permitting processes. It also excludes certain damages.'))
  it('never ends on a list fragment', () =>
    expect(plainSummary('<p>It limits review. It also limits the scope, including by</p><ul><li>exempting projects, and</li></ul>')).toBe('It limits review.'))
  it('cuts at a sentence boundary', () => expect(plainSummary(crs, 60)).toBe('This bill modifies federal permitting processes.'))
  it('clips at a word', () => expect(clip('Providing for congressional disapproval of the rule', 30)).toBe('Providing for congressional…'))
})
