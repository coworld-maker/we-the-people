/**
 * The weekly digest email — one template for account holders and ZIP-only
 * subscribers. Pure (no DB, no network) so it is unit-tested directly.
 *
 * Leads with data: three numbers, a mechanical one-line headline, then your
 * members' votes, then the closest votes. Short on purpose (about one phone
 * scroll). Rules (council, 2026-12-03): every number and sentence comes from
 * the official record and links to it; no "fact-checked" claims; no site
 * tallies under MIN_PUBLIC_TALLY; no party colours on positions; links only
 * open pages (link scanners click everything); works with images blocked.
 */

export const MIN_PUBLIC_TALLY = 25
const NAVY = '#0A2463'
const GOLD = '#E8B33C'
const SERIF = "Georgia,'Times New Roman',serif"

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
const href = (u: string) => esc(encodeURI(u))

/** Shorten long official titles ("Providing for congressional disapproval …") at a word boundary. */
export function clip(s: string, max = 140): string {
  if (s.length <= max) return s
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

/** Latest-action text that says nothing to a reader. */
export function isFillerAction(text: string | null | undefined): boolean {
  return !text || /^motion to reconsider laid on the table/i.test(text.trim())
}

export interface DigestMemberVote {
  choice: string            // "Yes" | "No" | "Present" | "Didn't vote"
  what: string              // "to pass" / "to adopt" / "to accept the Senate's changes"
  code: string
  title: string
  url: string
  date: string | null
  sourceUrl: string | null
}

export interface DigestMember {
  name: string              // "Jon Ossoff"
  role: string              // "Senator · D" / "Representative · GA-3 · R"
  photo: string             // public-domain official portrait URL
  initials: string
  votes: DigestMemberVote[]
  moreVotes: number         // votes this week not shown (cap), linked to the full record
  recordUrl: string
}

export interface DigestMovedBill {
  code: string
  title: string
  stage: string
  action: string | null
  date: string | null
  url: string
  coverage: { title: string; source: string; url: string } | null
}

export interface DigestCloseVote {
  code: string
  title: string
  url: string
  chamber: string
  what: string
  date: string | null
  yea: number
  nay: number
  coverage: { title: string; source: string; url: string } | null
}

export interface DigestQuestion {
  code: string
  title: string
  summary: string
  url: string
  tally: { yes: number; no: number } | null
}

export interface WeeklyDigest {
  weekOf: string
  greeting: string | null
  placeLabel: string | null           // null = no delegation known
  members: DigestMember[]
  numbers: { billsMoved: number; rollCalls: number; enacted: number }
  closest: DigestCloseVote[]
  followed: DigestMovedBill[]
  question: DigestQuestion | null
  links: { label: string; url: string }[]
  unsubUrl: string
  unsubLabel: string
}

export const memberVoteCount = (d: Pick<WeeklyDigest, 'members'>) => d.members.reduce((n, m) => n + m.votes.length + m.moreVotes, 0)

const label = (t: string) =>
  `<p style="margin:0 0 10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#6b7280;">${esc(t)}</p>`
const rule = `<tr><td style="padding:0 32px;"><div style="height:2px;background:${GOLD};line-height:2px;font-size:0;">&nbsp;</div></td></tr>`
const section = (inner: string, pad = '24px 32px') => `<tr><td style="padding:${pad};">${inner}</td></tr>`
/** "H.J.Res. 210" never splits across lines. */
const nb = (c: string) => esc(c).replace(/ /g, '&nbsp;')
const codeSpan = (c: string) => `<span style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;white-space:nowrap;">${nb(c)}</span>`

/** The hero: three numbers, then one mechanical sentence about the closest vote. */
function hero(d: WeeklyDigest): string {
  const votes = memberVoteCount(d)
  const top = d.closest[0]
  const cells: [string, string][] = [
    d.placeLabel ? [String(votes), votes === 1 ? 'vote by your delegation' : 'votes by your delegation'] : [d.numbers.billsMoved.toLocaleString('en-US'), 'bills had action'],
    top ? [`${top.yea}–${top.nay}`, `closest vote (${top.chamber})`] : [String(d.numbers.rollCalls), 'roll-call votes on bills'],
    [String(d.numbers.enacted), d.numbers.enacted === 1 ? 'bill became law' : 'bills became law'],
  ]
  const cell = ([v, l]: [string, string]) => `
    <td width="33%" valign="top" style="padding:0 6px;text-align:center;">
      <div style="font-family:${SERIF};font-size:34px;line-height:1.1;font-weight:700;color:${NAVY};">${esc(v)}</div>
      <div style="margin-top:4px;font-size:12px;line-height:1.3;color:#4b5563;">${esc(l)}</div>
    </td>`
  const headline = top
    ? `Closest vote of the week: the ${esc(top.chamber)} split ${top.yea}–${top.nay} on <a href="${href(top.url)}" style="color:${NAVY};text-decoration:underline;text-decoration-color:${GOLD};">${nb(top.code)}</a>.`
    : `${d.numbers.billsMoved.toLocaleString('en-US')} bills had action in Congress this week.`
  return section(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells.map(cell).join('')}</tr></table>
    <p style="margin:22px 0 0;font-family:${SERIF};font-size:20px;line-height:1.35;color:#111827;">${headline}</p>`, '28px 26px 24px')
}

function chip(choice: string): string {
  // Same neutral style for every position: the word carries the meaning.
  return `<span style="display:inline-block;min-width:34px;text-align:center;border:1px solid ${NAVY};border-radius:4px;padding:1px 6px;font-size:11px;font-weight:700;color:${NAVY};">${esc(choice.toUpperCase())}</span>`
}

function memberCard(m: DigestMember): string {
  const votes = m.votes.length === 0
    ? `<p style="margin:8px 0 0;font-size:13px;color:#6b7280;">No recorded votes on bills this week.</p>`
    : m.votes.map(v => `
      <tr><td valign="top" style="padding:8px 8px 0 0;width:44px;">${chip(v.choice)}</td>
        <td style="padding:8px 0 0;font-size:13px;line-height:1.45;color:#374151;">
          ${esc(v.what)} <a href="${href(v.url)}" style="color:${NAVY};font-weight:600;text-decoration:none;">${codeSpan(v.code)} ${esc(clip(v.title, 80))}</a>
          <span style="color:#9ca3af;font-size:11px;">${v.date ? ` · ${esc(v.date)}` : ''}${v.sourceUrl ? ` · <a href="${href(v.sourceUrl)}" style="color:#9ca3af;">record</a>` : ''}</span>
        </td></tr>`).join('')
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;border:1px solid #e5e7eb;border-radius:10px;">
      <tr><td style="padding:14px 16px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle" style="padding-right:12px;">
            <img src="${href(m.photo)}" width="44" height="44" alt="${esc(m.initials)}"
              style="display:block;width:44px;height:44px;border-radius:22px;object-fit:cover;background:#e5e7eb;color:${NAVY};font-size:14px;font-weight:700;text-align:center;line-height:44px;"/>
          </td>
          <td valign="middle">
            <div style="font-size:15px;font-weight:700;color:#111827;">${esc(m.name)}</div>
            <div style="font-size:12px;color:#6b7280;">${esc(m.role)}</div>
          </td>
        </tr></table>
        ${m.votes.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${votes}</table>` : votes}
        ${m.moreVotes > 0 ? `<p style="margin:8px 0 0 52px;font-size:12px;"><a href="${href(m.recordUrl)}" style="color:${NAVY};font-weight:600;">+${m.moreVotes} more vote${m.moreVotes === 1 ? '' : 's'} this week on the full record</a></p>` : ''}
      </td></tr>
    </table>`
}

function closeRow(c: DigestCloseVote): string {
  const total = c.yea + c.nay
  const y = total ? Math.max(1, Math.round((c.yea / total) * 100)) : 50
  return `
    <tr><td style="padding:0 0 18px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td valign="bottom"><a href="${href(c.url)}" style="font-size:14px;font-weight:600;color:${NAVY};text-decoration:none;line-height:1.4;">${codeSpan(c.code)} ${esc(clip(c.title, 90))}</a></td>
        <td valign="bottom" align="right" style="padding-left:12px;white-space:nowrap;font-family:${SERIF};font-size:20px;font-weight:700;color:#111827;">${c.yea}–${c.nay}</td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>
        <td width="${y}%" style="background:${NAVY};height:10px;font-size:0;line-height:0;">&nbsp;</td>
        <td width="${100 - y}%" style="background:#cbd5e1;height:10px;font-size:0;line-height:0;">&nbsp;</td>
      </tr></table>
      <div style="margin-top:4px;font-size:11px;color:#6b7280;">Yea ${c.yea} · Nay ${c.nay} · ${esc(c.chamber)} vote ${esc(c.what)}${c.date ? ` · ${esc(c.date)}` : ''}</div>
      ${c.coverage ? `<div style="margin-top:3px;font-size:11px;color:#6b7280;">In the news: <a href="${href(c.coverage.url)}" style="color:#4b5563;">${esc(c.coverage.title)}</a> (${esc(c.coverage.source)})</div>` : ''}
    </td></tr>`
}

function followedRow(b: DigestMovedBill): string {
  return `<tr><td style="padding:6px 0;font-size:13px;line-height:1.45;color:#374151;">
    <a href="${href(b.url)}" style="color:${NAVY};font-weight:600;text-decoration:none;">${codeSpan(b.code)} ${esc(clip(b.title, 90))}</a>
    <span style="color:#6b7280;"> · ${esc(b.stage)}${b.action && !isFillerAction(b.action) ? ` · ${esc(clip(b.action, 120))}` : ''}</span></td></tr>`
}

/** Hidden inbox preview line, from the data. */
export function digestPreheader(d: WeeklyDigest): string {
  const parts: string[] = []
  const votes = memberVoteCount(d)
  if (d.placeLabel && d.members.length) {
    const names = d.members.map(m => m.name.split(' ').slice(-1)[0])
    parts.push(`${names.join(', ')}: ${votes} vote${votes === 1 ? '' : 's'} on bills`)
  }
  if (d.closest[0]) parts.push(`Closest: ${d.closest[0].yea}–${d.closest[0].nay} in the ${d.closest[0].chamber}`)
  if (d.numbers.enacted) parts.push(`${d.numbers.enacted} new law${d.numbers.enacted === 1 ? '' : 's'}`)
  return parts.join(' · ') || 'Your week in Congress, from the official record'
}

export function buildWeeklyDigestHtml(d: WeeklyDigest): string {
  const pre = digestPreheader(d)
  const delegation = d.placeLabel == null || d.members.length === 0 ? '' :
    rule + section(label(`Your delegation · ${d.placeLabel}`) + d.members.map(memberCard).join(''))
  const closest = d.closest.length ? rule + section(label('Closest votes this week') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.closest.map(closeRow).join('')}</table>`, '24px 32px 6px') : ''
  const followed = d.followed.length ? rule + section(label("Bills you're following") +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.followed.map(followedRow).join('')}</table>`) : ''
  const question = d.question ? rule + section(`
    ${label('One question for you')}
    <p style="margin:0;font-family:${SERIF};font-size:19px;line-height:1.35;color:#111827;">Would you vote Yes or No on ${nb(d.question.code)}, the ${esc(d.question.title)}?</p>
    <p style="margin:10px 0 0;font-size:13px;color:#4b5563;line-height:1.6;">${esc(d.question.summary)} <span style="color:#9ca3af;">(Congressional Research Service)</span></p>
    <p style="margin:16px 0 0;"><a href="${href(d.question.url)}" style="display:inline-block;background:${NAVY};color:#ffffff;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;text-decoration:none;">Read it and vote</a></p>
    ${d.question.tally ? `<p style="margin:10px 0 0;font-size:12px;color:#6b7280;">So far on Democracy Unlocked: ${d.question.tally.yes} Yes · ${d.question.tally.no} No</p>` : ''}`) : ''

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="color-scheme" content="light"/><meta name="supported-color-schemes" content="light"/>
<title>Your week in Congress</title></head>
<body style="margin:0;padding:0;background:#eef1f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(pre)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6;padding:24px 10px;"><tr><td>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:${NAVY};padding:20px 32px;border-bottom:4px solid ${GOLD};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font-family:${SERIF};font-size:20px;font-weight:700;color:#ffffff;">Democracy Unlocked</td>
          <td align="right" style="font-size:12px;color:#B7C1D8;white-space:nowrap;">Week of ${esc(d.weekOf)}</td>
        </tr></table>
      </td></tr>
      ${hero(d)}
      ${delegation}
      ${closest}
      ${followed}
      ${question}
      ${rule}
      ${section(`<p style="margin:0;font-size:13px;color:#374151;line-height:1.6;">${d.greeting ? `${esc(d.greeting)}, this` : 'This'} email is new. Reply and tell us one thing to cut or add; a person reads every reply.</p>
        <p style="margin:12px 0 0;font-size:12px;color:#6b7280;line-height:1.8;">${d.links.map(l => `<a href="${href(l.url)}" style="color:${NAVY};font-weight:600;">${esc(l.label)}</a>`).join(' &nbsp;·&nbsp; ')}</p>`)}
      <tr><td style="padding:16px 32px;background:#f7f8fb;border-top:1px solid #e5e7eb;">
        <p style="margin:0;font-size:11px;color:#6b7280;line-height:1.6;">
          Nonpartisan · Not affiliated with the U.S. Government · Votes from the House Clerk and senate.gov · Bills from Congress.gov · Summaries by the Congressional Research Service · News links are outside coverage, not checked or endorsed by us.<br/>
          <a href="${href(d.unsubUrl)}" style="color:#6b7280;">${esc(d.unsubLabel)}</a>
        </p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

/** Subject line: leads with the most personal number available. */
export function digestSubject(d: Pick<WeeklyDigest, 'placeLabel' | 'members' | 'followed' | 'numbers' | 'closest'>): string {
  const votes = memberVoteCount(d)
  const close = d.closest[0] ? ` · closest was ${d.closest[0].yea}–${d.closest[0].nay}` : ''
  if (d.placeLabel && votes > 0) return `Your delegation cast ${votes} vote${votes === 1 ? '' : 's'} this week${close}`
  if (d.followed.length > 0) return `${d.followed.length} bill${d.followed.length === 1 ? '' : 's'} you follow moved this week${close}`
  return `${d.numbers.billsMoved.toLocaleString('en-US')} bills moved in Congress this week${close}`
}

/**
 * CRS summary HTML → plain text for the email: drops the leading bolded title
 * paragraph, strips tags, decodes common entities, keeps whole sentences up to
 * `max` characters (a cut summary ends with "…", never mid-word).
 */
export function plainSummary(html: string, max = 360): string {
  const text = html
    .replace(/^\s*<p>\s*(<strong>[\s\S]*?<\/strong>\s*)+<\/p>/i, '')
    .replace(/<\/(p|li|div)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim()
  const lastEnd = Math.max(text.lastIndexOf('. '), text.lastIndexOf('.'))
  if (text.length <= max) {
    // Ends mid-list or mid-sentence: drop the fragment after the last full stop.
    return /[.!?)]$/.test(text) || lastEnd < 0 ? text : text.slice(0, lastEnd + 1)
  }
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? []
  let out = ''
  for (const s of sentences) {
    if ((out + s).length > max) break
    out += s
  }
  if (out.trim()) return out.trim()
  return text.slice(0, max).replace(/\s+\S*$/, '') + '…'
}
