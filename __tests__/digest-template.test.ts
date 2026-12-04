import { describe, it, expect } from 'vitest'
import { buildWeeklyDigestHtml, buildWeeklyDigestText, digestSubject, digestPreheader, plainSummary, clip, isFillerAction, MIN_PUBLIC_TALLY, type WeeklyDigest, type DigestMember } from '@/lib/digest/template'

const member = (name: string, n: number): DigestMember => ({
  name, role: 'U.S. Senate · Democrat', photo: 'https://x/p.jpg', moreVotes: 0, recordUrl: 'https://x/s',
  votes: Array.from({ length: n }, () => ({ choice: 'Yes', action: 'to pass it', title: 'Some Act', explain: { text: 'This bill does a thing.', ai: false }, code: 'H.R. 1', url: 'https://x/b', date: 'Dec 3', sourceUrl: 'https://x/r' })),
})
const base: WeeklyDigest = {
  weekOf: 'Dec 7, 2026', greeting: null, placeLabel: 'GA-3', placeName: "Georgia's 3rd District",
  members: [member('Jon Ossoff', 2), member('Raphael G. Warnock', 0)],
  numbers: { billsMoved: 149, rollCalls: 10, enacted: 5 },
  closest: [{ code: 'H.J.Res. 210', title: 'Cancel an EPA rule: Ships at berth', phrase: 'cancelling an EPA rule on ships at berth', explain: null, url: 'https://x', chamber: 'Senate', action: 'to pass it', date: 'Dec 3', yes: 51, no: 46, coverage: null }],
  followed: [], question: null, links: [], signupUrl: 'https://x/digest', unsubUrl: 'https://x/u', unsubLabel: 'Unsubscribe',
}

describe('weekly digest template', () => {
  it('leads with data, then a plain-English headline', () => {
    const html = buildWeeklyDigestHtml(base)
    const hero = html.indexOf('votes by your members of Congress')
    expect(hero).toBeGreaterThan(0)
    expect(hero).toBeLessThan(html.indexOf("Your members of Congress · Georgia&#39;s 3rd District"))
    expect(html).toContain('Closest vote of the week: the Senate split 51–46 on <a')
    expect(html).toContain('cancelling an EPA rule on ships at berth</a>.')
  })
  it('no legal jargon in the reader-facing labels', () => {
    const html = buildWeeklyDigestHtml(base)
    for (const j of ['Yea', 'Nay', 'roll-call', 'Roll call']) expect(html).not.toContain(j)
    expect(html).toContain('51 Yes · 46 No')
  })
  it('bill numbers are small and never wrap', () => expect(buildWeeklyDigestHtml(base)).toContain('H.J.Res.&nbsp;210'))
  it('shows the official summary sentence under a vote', () => expect(buildWeeklyDigestHtml(base)).toContain('This bill does a thing.'))
  it('counts and links votes beyond the cap', () => {
    const d = { ...base, members: [{ ...member('Brian Jack', 5), moreVotes: 2 }] }
    expect(buildWeeklyDigestHtml(d)).toContain('See 2 more votes by Brian this week')
    expect(digestSubject(d)).toContain('cast 7 votes')
  })
  it('says so when a member cast no votes', () =>
    expect(buildWeeklyDigestHtml(base)).toContain('No recorded votes on bills this week.'))
  it('asks readers to forward, naming their district', () =>
    expect(buildWeeklyDigestHtml(base)).toContain('Know someone else in Georgia&#39;s 3rd District?'))
  it('escapes record text', () =>
    expect(buildWeeklyDigestHtml({ ...base, members: [member('<b>x</b>', 0)] })).not.toContain('<b>x</b>'))
  it('never claims fact-checking; labels news as outside coverage', () => {
    const html = buildWeeklyDigestHtml(base).toLowerCase()
    expect(html).not.toContain('fact-check')
    expect(html).toContain('not checked or endorsed by us')
  })
  it('stays small at maximum size (Gmail clips at 102KB)', () => {
    const html = buildWeeklyDigestHtml({
      ...base, members: [member('A', 5), member('B', 5), member('C', 5)],
      closest: Array(3).fill({ ...base.closest[0], title: 'q'.repeat(140), explain: { text: 'e'.repeat(220), ai: true } }),
      followed: Array(5).fill({ code: 'H.R. 1', title: 'y'.repeat(140), stage: 'Became law', action: 'z'.repeat(300), date: 'Dec 2', url: 'https://x' }),
      question: { code: 'H.R. 2', phrase: 'the X Act', summary: 's'.repeat(360), url: 'https://x#vote', tally: null },
    })
    expect(Buffer.byteLength(html)).toBeLessThan(45_000)
  })
  it('plain-text version carries the same facts', () => {
    const t = buildWeeklyDigestText(base)
    expect(t).toContain('Closest vote of the week: the Senate split 51–46 on cancelling an EPA rule on ships at berth.')
    expect(t).toContain('YES: Some Act (H.R. 1, vote to pass it)')
    expect(t).toContain('Unsubscribe: https://x/u')
  })
  it('hides filler latest actions', () => {
    expect(isFillerAction('Motion to reconsider laid on the table Agreed to without objection.')).toBe(true)
    expect(isFillerAction('Signed by President.')).toBe(false)
  })
  it('site tally threshold', () => expect(MIN_PUBLIC_TALLY).toBeGreaterThanOrEqual(25))
})

describe('subject and preheader lead with numbers', () => {
  it('subject', () => expect(digestSubject(base)).toBe('Your members of Congress cast 2 votes this week · closest was 51–46'))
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

describe('plainSummary with abbreviations', () => {
  it('never starts on a fragment after e.g.', () => {
    const s = plainSummary('<p>This bill says franchisors are joint employers only if they control the terms of employment (e.g., directly hiring or firing employees on a regular basis). (The NLRA provides bargaining rights.)</p><p>Specifically, the bill provides</p>', 360)
    expect(s.startsWith('This bill says')).toBe(true)
    expect(s).not.toMatch(/^,/)
  })
  it('headline has no double stop after a clipped phrase', () => {
    const html = buildWeeklyDigestHtml({ ...base, closest: [{ ...base.closest[0], phrase: 'w '.repeat(80) }] })
    expect(html).not.toContain('…</a>.')
  })
})

describe('AI summary lines', () => {
  const aiVote = (m: DigestMember): DigestMember => ({ ...m, votes: m.votes.map(v => ({ ...v, explain: { text: 'Creates a task force on payment scams.', ai: true } })) })
  it('are always labelled in HTML and text', () => {
    const d = { ...base, members: [aiVote(member('A', 1))] }
    expect(buildWeeklyDigestHtml(d)).toContain('Creates a task force on payment scams. <span')
    expect(buildWeeklyDigestHtml(d)).toContain('(AI summary)')
    expect(buildWeeklyDigestText(d)).toContain('Creates a task force on payment scams. (AI summary)')
  })
  it('official summaries carry no AI label', () =>
    expect(buildWeeklyDigestHtml(base)).not.toContain('(AI summary)'))
  it('footer explains the label', () =>
    expect(buildWeeklyDigestHtml(base)).toContain('written by AI from the bill and can be wrong'))
})
