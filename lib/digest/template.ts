/**
 * The weekly digest email — one template for account holders and ZIP-only
 * subscribers. Pure (no DB, no network) so it is unit-tested directly.
 *
 * Rules (council, 2026-12-03): every number and sentence comes from the
 * official record and links to it; no "fact-checked" claims; no user tallies
 * under MIN_PUBLIC_TALLY; no party colours; no one-click actions in links
 * (link scanners click them) — links only open pages; no images.
 */

export const MIN_PUBLIC_TALLY = 25
const NAVY = '#0A2463'

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
const href = (u: string) => esc(encodeURI(u))

export interface DigestVoteLine {
  member: string            // "Sen. Jon Ossoff (D)"
  sentence: string          // "Voted Yes to pass"
  code: string              // "H.R. 1234"
  title: string
  url: string
  date: string | null
  sourceUrl: string | null
  tally: { yea: number; nay: number } | null   // whole chamber, this roll call
}

export interface DigestMovedBill {
  code: string
  title: string
  stage: string             // "Passed Chamber"
  action: string | null     // latest action text, verbatim
  date: string | null
  url: string
  coverage: { title: string; source: string; url: string } | null
}

export interface DigestCloseVote {
  code: string
  title: string
  url: string
  chamber: string           // "House" / "Senate"
  what: string              // "to pass" / "to adopt"
  date: string | null
  yea: number
  nay: number
  coverage: { title: string; source: string; url: string } | null
}

export interface DigestQuestion {
  code: string
  title: string
  summary: string           // CRS summary, trimmed
  url: string               // bill page #vote
  tally: { yes: number; no: number } | null    // only when >= MIN_PUBLIC_TALLY
}

export interface WeeklyDigest {
  weekOf: string                       // "Dec 7, 2026"
  greeting: string | null              // first name, account holders only
  placeLabel: string | null            // "GA-3" / "Georgia senators"; null = no delegation known
  delegationNames: string[]
  votes: DigestVoteLine[]
  numbers: { billsMoved: number; rollCalls: number; enacted: number }
  becameLaw: DigestMovedBill[]
  closest: DigestCloseVote[]
  followed: DigestMovedBill[]
  question: DigestQuestion | null
  quickLinks: { label: string; url: string }[]
  constitution: { text: string; cite: string }
  unsubUrl: string
  unsubLabel: string
  siteUrl: string
}

const label = (t: string) =>
  `<p style="margin:0 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#6b7280;">${esc(t)}</p>`
const section = (inner: string, pad = '24px 32px 0') => `<tr><td style="padding:${pad};">${inner}</td></tr>`

/** Neutral two-part bar: Yea dark, Nay light. No party colours. */
function tallyBar(yea: number, nay: number): string {
  const total = yea + nay
  if (total === 0) return ''
  const y = Math.max(1, Math.round((yea / total) * 100))
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>
      <td width="${y}%" style="background:${NAVY};height:6px;font-size:0;line-height:0;border-radius:3px 0 0 3px;">&nbsp;</td>
      <td width="${100 - y}%" style="background:#cbd5e1;height:6px;font-size:0;line-height:0;border-radius:0 3px 3px 0;">&nbsp;</td>
    </tr></table>
    <div style="margin-top:3px;font-size:11px;color:#6b7280;">Whole chamber: Yea ${yea} · Nay ${nay}</div>`
}

function voteRow(v: DigestVoteLine): string {
  return `
    <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
      <div style="font-size:12px;font-weight:700;color:#374151;">${esc(v.member)} · ${esc(v.sentence)}</div>
      <a href="${href(v.url)}" style="display:block;margin-top:3px;font-size:14px;font-weight:600;color:${NAVY};text-decoration:none;line-height:1.4;">
        <span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;">${esc(v.code)}</span> ${esc(v.title)}</a>
      ${v.tally ? tallyBar(v.tally.yea, v.tally.nay) : ''}
      <div style="margin-top:3px;font-size:11px;color:#6b7280;">${v.date ? esc(v.date) : ''}${v.sourceUrl ? `${v.date ? ' · ' : ''}<a href="${href(v.sourceUrl)}" style="color:#6b7280;">Official record</a>` : ''}</div>
    </td></tr>`
}

function billRow(b: DigestMovedBill): string {
  return `
    <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
      <a href="${href(b.url)}" style="font-size:14px;font-weight:600;color:${NAVY};text-decoration:none;line-height:1.4;">
        <span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;">${esc(b.code)}</span> ${esc(b.title)}</a>
      <div style="margin-top:4px;font-size:12px;color:#374151;">
        <span style="display:inline-block;border:1px solid #cbd5e1;border-radius:9999px;padding:0 8px;font-weight:600;">${esc(b.stage)}</span>
        ${b.date ? `<span style="margin-left:6px;color:#6b7280;">${esc(b.date)}</span>` : ''}</div>
      ${b.action && !isFillerAction(b.action) ? `<div style="margin-top:4px;font-size:12px;color:#4b5563;line-height:1.5;">${esc(b.action)}</div>` : ''}
      ${b.coverage ? `<div style="margin-top:4px;font-size:12px;color:#6b7280;">In the news: <a href="${href(b.coverage.url)}" style="color:#4b5563;">${esc(b.coverage.title)}</a> (${esc(b.coverage.source)})</div>` : ''}
    </td></tr>`
}

function closeRow(c: DigestCloseVote): string {
  return `
    <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
      <a href="${href(c.url)}" style="font-size:14px;font-weight:600;color:${NAVY};text-decoration:none;line-height:1.4;">
        <span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;">${esc(c.code)}</span> ${esc(c.title)}</a>
      <div style="margin-top:2px;font-size:12px;color:#374151;">${esc(c.chamber)} vote ${esc(c.what)}${c.date ? ` · ${esc(c.date)}` : ''} · margin of ${Math.abs(c.yea - c.nay)}</div>
      ${tallyBar(c.yea, c.nay).replace('Whole chamber: ', '')}
      ${c.coverage ? `<div style="margin-top:4px;font-size:12px;color:#6b7280;">In the news: <a href="${href(c.coverage.url)}" style="color:#4b5563;">${esc(c.coverage.title)}</a> (${esc(c.coverage.source)})</div>` : ''}
    </td></tr>`
}

/** Shorten long official titles ("Providing for congressional disapproval …") at a word boundary. */
export function clip(s: string, max = 140): string {
  if (s.length <= max) return s
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

/** Latest-action text that says nothing to a reader. */
export function isFillerAction(text: string | null | undefined): boolean {
  return !text || /^motion to reconsider laid on the table/i.test(text.trim())
}

const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`

export function buildWeeklyDigestHtml(d: WeeklyDigest): string {
  const n = d.numbers
  const stat = (value: number, what: string) =>
    `<td width="33%" style="padding:12px 8px;text-align:center;border:1px solid #e5e7eb;border-radius:8px;">
       <div style="font-size:22px;font-weight:800;color:${NAVY};">${value.toLocaleString('en-US')}</div>
       <div style="font-size:11px;color:#6b7280;line-height:1.3;">${esc(what)}</div></td>`

  const delegation = d.placeLabel == null ? '' : section(
    label(`How your delegation voted · ${d.placeLabel}`) +
    (d.votes.length > 0
      ? table(d.votes.map(voteRow).join(''))
      : `<p style="margin:0;font-size:14px;color:#4b5563;line-height:1.6;">No recorded votes on bills this week from ${esc(d.delegationNames.join(', ') || 'your delegation')}.</p>`))

  const question = d.question ? section(`
    ${label('One question for you')}
    <p style="margin:0;font-size:15px;font-weight:700;color:#111827;line-height:1.4;">Would you vote Yes or No on ${esc(d.question.code)}?</p>
    <p style="margin:4px 0 0;font-size:13px;color:#374151;line-height:1.5;">${esc(d.question.title)}</p>
    <p style="margin:8px 0 0;font-size:12px;color:#4b5563;line-height:1.6;">${esc(d.question.summary)} <span style="color:#6b7280;">(Congressional Research Service summary)</span></p>
    <p style="margin:12px 0 0;">
      <a href="${href(d.question.url)}" style="display:inline-block;background:${NAVY};color:#ffffff;font-weight:700;font-size:13px;padding:10px 18px;border-radius:8px;text-decoration:none;">Read it and cast your vote</a>
    </p>
    ${d.question.tally ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">So far on Democracy Unlocked: ${d.question.tally.yes} Yes · ${d.question.tally.no} No</p>` : ''}`) : ''

  const body = `
    ${section(`<p style="margin:0;font-size:15px;color:#111827;line-height:1.6;">${d.greeting ? `Hi ${esc(d.greeting)}, here` : 'Here'} is what Congress did the week before ${esc(d.weekOf)}, straight from the official record.</p>`, '28px 32px 0')}
    ${delegation}
    ${section(label('By the numbers') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>
      ${stat(n.billsMoved, 'bills had action')}${stat(n.rollCalls, 'roll-call votes on bills')}${stat(n.enacted, 'became law')}</tr></table>`)}
    ${d.closest.length ? section(label('Closest votes this week') + table(d.closest.map(closeRow).join(''))) : ''}
    ${d.becameLaw.length ? section(label('Became law this week') + `<ul style="margin:0;padding-left:18px;font-size:13px;color:#374151;line-height:1.6;">${d.becameLaw.map(b =>
      `<li><a href="${href(b.url)}" style="color:${NAVY};text-decoration:none;"><span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;">${esc(b.code)}</span> ${esc(b.title)}</a></li>`).join('')}</ul>`) : ''}
    ${d.followed.length ? section(label("Bills you're following") + table(d.followed.map(billRow).join(''))) : ''}
    ${question}
    ${section(label('Quick links') + d.quickLinks.map(l =>
      `<a href="${href(l.url)}" style="display:inline-block;margin:0 6px 6px 0;padding:6px 12px;border:1px solid #cbd5e1;border-radius:9999px;font-size:12px;font-weight:600;color:${NAVY};text-decoration:none;">${esc(l.label)}</a>`).join(''))}
    ${section(`${label(`From the Constitution · ${d.constitution.cite}`)}
      <p style="margin:0;font-size:13px;color:#374151;line-height:1.6;font-style:italic;border-left:3px solid #E8B33C;padding-left:12px;">&ldquo;${esc(d.constitution.text)}&rdquo;</p>`)}
    ${section(`<p style="margin:0;font-size:13px;color:#374151;line-height:1.6;">This email is new. Reply and tell us one thing to cut or add; a person reads every reply.</p>`, '24px 32px 28px')}`

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Your week in Congress</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px;"><tr><td>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:${NAVY};padding:22px 32px;">
        <p style="margin:0;font-size:18px;font-weight:800;color:#ffffff;">Democracy Unlocked</p>
        <p style="margin:4px 0 0;font-size:13px;color:#B7C1D8;">Your week in Congress · ${esc(d.weekOf)}</p>
      </td></tr>
      ${body}
      <tr><td style="padding:18px 32px;border-top:1px solid #e5e7eb;background:#f9fafb;">
        <p style="margin:0;font-size:11px;color:#6b7280;line-height:1.6;">
          Nonpartisan · Not affiliated with the U.S. Government<br/>
          Votes from the House Clerk and senate.gov · Bills and actions from Congress.gov · Summaries by the Congressional Research Service<br/>
          News links are coverage from outside outlets, not checked or endorsed by us.<br/>
          <a href="${href(d.unsubUrl)}" style="color:#6b7280;">${esc(d.unsubLabel)}</a>
        </p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

/** Subject line: personal when there is something personal to say. */
export function digestSubject(d: Pick<WeeklyDigest, 'placeLabel' | 'votes' | 'followed' | 'numbers'>): string {
  if (d.placeLabel && d.votes.length > 0) {
    return `Your delegation cast ${d.votes.length} vote${d.votes.length === 1 ? '' : 's'} on bills this week`
  }
  if (d.followed.length > 0) return `${d.followed.length} bill${d.followed.length === 1 ? '' : 's'} you follow moved this week`
  return `${d.numbers.billsMoved.toLocaleString('en-US')} bills moved in Congress this week`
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
  if (text.length <= max) return text
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? []
  let out = ''
  for (const s of sentences) {
    if ((out + s).length > max) break
    out += s
  }
  if (out.trim()) return out.trim()
  return text.slice(0, max).replace(/\s+\S*$/, '') + '…'
}
