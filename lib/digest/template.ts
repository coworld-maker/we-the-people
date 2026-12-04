/**
 * The weekly digest email — one template for account holders and ZIP-only
 * subscribers. Pure (no DB, no network) so it is unit-tested directly.
 *
 * Leads with data, in plain English: three numbers, a one-line headline,
 * your members' votes, the closest votes, one question. About one phone
 * scroll. Plain language is mechanical (lib/digest/plainLanguage.ts) plus
 * the official CRS summary's first sentence — no AI wording.
 *
 * Rules (council, 2026-12-03): every number and sentence comes from the
 * official record and links to it; no "fact-checked" claims; no site tallies
 * under MIN_PUBLIC_TALLY; no party colours on positions; links only open
 * pages (link scanners click everything); readable with images blocked.
 */

import { sentences } from '@/lib/digest/plainLanguage'

export const MIN_PUBLIC_TALLY = 25
const NAVY = '#0A2463'
const GOLD = '#E8B33C'
const SERIF = "Georgia,'Times New Roman',serif"

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
const href = (u: string) => esc(encodeURI(u))
/** "H.J.Res. 210" never splits across lines. */
const nb = (c: string) => esc(c).replace(/ /g, '&nbsp;')

/** Shorten long titles at a word boundary. */
export function clip(s: string, max = 140): string {
  if (s.length <= max) return s
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

/** Latest-action text that says nothing to a reader. */
export function isFillerAction(text: string | null | undefined): boolean {
  return !text || /^motion to reconsider laid on the table/i.test(text.trim())
}

/** One plain sentence about a bill; `ai` marks an AI-written line, which is always labelled. */
export interface Explain { text: string; ai: boolean }

const AI_TAG = 'AI summary'
const explainHtml = (e: Explain | null) => e
  ? `<div style="margin-top:2px;font-size:12px;color:#4b5563;line-height:1.5;">${esc(e.text)}${e.ai ? ` <span style="color:#6b7280;font-style:italic;white-space:nowrap;">(${AI_TAG})</span>` : ''}</div>`
  : ''
const explainText = (e: Explain) => e.ai ? `${e.text} (${AI_TAG})` : e.text

export interface DigestMemberVote {
  choice: string            // "Yes" | "No" | "Present" | "Didn't vote"
  action: string            // "to pass it" / "to accept the Senate's changes"
  title: string             // plain title ("Cancel an EPA rule: …")
  explain: Explain | null   // CRS first sentence, else the AI TL;DR (labelled)
  code: string              // "H.J.Res. 210", shown small
  url: string
  date: string | null
  sourceUrl: string | null
}

export interface DigestMember {
  name: string
  role: string              // "U.S. House · Georgia's 3rd District · Republican"
  photo: string             // our /api/rep-photo URL (falls back to initials)
  votes: DigestMemberVote[]
  moreVotes: number
  recordUrl: string
}

export interface DigestMovedBill {
  code: string
  title: string
  stage: string             // plain ("Passed the House or Senate")
  action: string | null
  date: string | null
  url: string
}

export interface DigestCloseVote {
  code: string
  title: string             // plain title
  phrase: string            // reads after "on …" in the headline
  explain: Explain | null
  url: string
  chamber: string
  action: string
  date: string | null
  yes: number
  no: number
  coverage: { title: string; source: string; url: string } | null
}

export interface DigestQuestion {
  code: string
  phrase: string
  summary: string
  url: string
  tally: { yes: number; no: number } | null
}

export interface WeeklyDigest {
  weekOf: string
  greeting: string | null
  placeLabel: string | null           // "GA-3"; null = no delegation known
  placeName: string | null            // "Georgia's 3rd District"
  members: DigestMember[]
  numbers: { billsMoved: number; rollCalls: number; enacted: number }
  closest: DigestCloseVote[]
  followed: DigestMovedBill[]
  question: DigestQuestion | null
  links: { label: string; url: string }[]
  signupUrl: string
  unsubUrl: string
  unsubLabel: string
}

export const memberVoteCount = (d: Pick<WeeklyDigest, 'members'>) => d.members.reduce((n, m) => n + m.votes.length + m.moreVotes, 0)

const label = (t: string) =>
  `<p style="margin:0 0 10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#6b7280;">${esc(t)}</p>`
const rule = `<tr><td style="padding:0 32px;"><div style="height:2px;background:${GOLD};line-height:2px;font-size:0;">&nbsp;</div></td></tr>`
const section = (inner: string, pad = '24px 32px') => `<tr><td style="padding:${pad};">${inner}</td></tr>`
const small = (s: string) => `<span style="color:#9ca3af;font-size:11px;">${s}</span>`

function heroCells(d: WeeklyDigest): [string, string][] {
  const votes = memberVoteCount(d)
  const top = d.closest[0]
  return [
    d.placeLabel ? [String(votes), votes === 1 ? 'vote by your members of Congress' : 'votes by your members of Congress'] : [d.numbers.billsMoved.toLocaleString('en-US'), 'bills had action'],
    top ? [`${top.yes}–${top.no}`, `closest vote (${top.chamber})`] : [String(d.numbers.rollCalls), 'recorded votes on bills'],
    [String(d.numbers.enacted), d.numbers.enacted === 1 ? 'bill became law' : 'bills became law'],
  ]
}

function headlineText(d: WeeklyDigest): string {
  const top = d.closest[0]
  return top
    ? `Closest vote of the week: the ${top.chamber} split ${top.yes}–${top.no} on ${top.phrase}.`
    : `${d.numbers.billsMoved.toLocaleString('en-US')} bills had action in Congress this week.`
}

function hero(d: WeeklyDigest): string {
  const top = d.closest[0]
  const cell = ([v, l]: [string, string]) => `
    <td width="33%" valign="top" style="padding:0 6px;text-align:center;">
      <div style="font-family:${SERIF};font-size:34px;line-height:1.1;font-weight:700;color:${NAVY};">${esc(v)}</div>
      <div style="margin-top:4px;font-size:12px;line-height:1.3;color:#4b5563;">${esc(l)}</div>
    </td>`
  const headline = top
    ? `Closest vote of the week: the ${esc(top.chamber)} split ${top.yes}–${top.no} on <a href="${href(top.url)}" style="color:${NAVY};text-decoration:underline;text-decoration-color:${GOLD};">${esc(clip(top.phrase, 110))}</a>${clip(top.phrase, 110).endsWith('…') ? '' : '.'}`
    : esc(headlineText(d))
  return section(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${heroCells(d).map(cell).join('')}</tr></table>
    <p style="margin:22px 0 0;font-family:${SERIF};font-size:20px;line-height:1.35;color:#111827;">${headline}</p>`, '28px 26px 24px')
}

function chip(choice: string): string {
  // Same neutral style for every position: the word carries the meaning.
  return `<span style="display:inline-block;min-width:34px;text-align:center;border:1px solid ${NAVY};border-radius:4px;padding:1px 6px;font-size:11px;font-weight:700;color:${NAVY};">${esc(choice.toUpperCase())}</span>`
}

function memberCard(m: DigestMember): string {
  const first = m.name.split(' ')[0]
  const rows = m.votes.map(v => `
      <tr><td valign="top" style="padding:10px 8px 0 0;width:44px;">${chip(v.choice)}</td>
        <td style="padding:10px 0 0;font-size:14px;line-height:1.45;color:#111827;">
          <a href="${href(v.url)}" style="color:${NAVY};font-weight:600;text-decoration:none;">${esc(clip(v.title, 110))}</a>
          ${explainHtml(v.explain)}
          <div style="margin-top:2px;">${small(`Vote ${esc(v.action)} · ${nb(v.code)}${v.date ? ` · ${esc(v.date)}` : ''}${v.sourceUrl ? ` · <a href="${href(v.sourceUrl)}" style="color:#9ca3af;">official record</a>` : ''}`)}</div>
        </td></tr>`).join('')
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;border:1px solid #e5e7eb;border-radius:10px;">
      <tr><td style="padding:14px 16px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle" style="padding-right:12px;">
            <img src="${href(m.photo)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:22px;background:#e5e7eb;"/>
          </td>
          <td valign="middle">
            <div style="font-size:15px;font-weight:700;color:#111827;">${esc(m.name)}</div>
            <div style="font-size:12px;color:#6b7280;">${esc(m.role)}</div>
          </td>
        </tr></table>
        ${m.votes.length
          ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`
          : `<p style="margin:10px 0 0;font-size:13px;color:#6b7280;">No recorded votes on bills this week.</p>`}
        ${m.moreVotes > 0 ? `<p style="margin:10px 0 0 52px;font-size:12px;"><a href="${href(m.recordUrl)}" style="color:${NAVY};font-weight:600;">See ${m.moreVotes} more vote${m.moreVotes === 1 ? '' : 's'} by ${esc(first)} this week</a></p>` : ''}
      </td></tr>
    </table>`
}

function closeRow(c: DigestCloseVote): string {
  const total = c.yes + c.no
  const y = total ? Math.max(1, Math.round((c.yes / total) * 100)) : 50
  return `
    <tr><td style="padding:0 0 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td valign="bottom"><a href="${href(c.url)}" style="font-size:14px;font-weight:600;color:${NAVY};text-decoration:none;line-height:1.4;">${esc(clip(c.title, 110))}</a></td>
        <td valign="bottom" align="right" style="padding-left:12px;white-space:nowrap;font-family:${SERIF};font-size:20px;font-weight:700;color:#111827;">${c.yes}–${c.no}</td>
      </tr></table>
      ${explainHtml(c.explain)}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>
        <td width="${y}%" style="background:${NAVY};height:10px;font-size:0;line-height:0;">&nbsp;</td>
        <td width="${100 - y}%" style="background:#cbd5e1;height:10px;font-size:0;line-height:0;">&nbsp;</td>
      </tr></table>
      <div style="margin-top:4px;">${small(`${c.yes} Yes · ${c.no} No · ${esc(c.chamber)} vote ${esc(c.action)} · ${nb(c.code)}${c.date ? ` · ${esc(c.date)}` : ''}`)}</div>
      ${c.coverage ? `<div style="margin-top:3px;font-size:11px;color:#6b7280;">In the news: <a href="${href(c.coverage.url)}" style="color:#4b5563;">${esc(c.coverage.title)}</a> (${esc(c.coverage.source)})</div>` : ''}
    </td></tr>`
}

function followedRow(b: DigestMovedBill): string {
  return `<tr><td style="padding:6px 0;font-size:14px;line-height:1.45;color:#374151;">
    <a href="${href(b.url)}" style="color:${NAVY};font-weight:600;text-decoration:none;">${esc(clip(b.title, 110))}</a>
    <div>${small(`${esc(b.stage)}${b.action && !isFillerAction(b.action) ? ` · ${esc(clip(b.action, 120))}` : ''} · ${nb(b.code)}`)}</div></td></tr>`
}

/** Hidden inbox preview line, from the data. */
export function digestPreheader(d: WeeklyDigest): string {
  const parts: string[] = []
  const votes = memberVoteCount(d)
  if (d.placeLabel && d.members.length) {
    const names = d.members.map(m => m.name.split(' ').slice(-1)[0])
    parts.push(`${names.join(', ')}: ${votes} vote${votes === 1 ? '' : 's'} on bills`)
  }
  if (d.closest[0]) parts.push(`Closest: ${d.closest[0].yes}–${d.closest[0].no} in the ${d.closest[0].chamber}`)
  if (d.numbers.enacted) parts.push(`${d.numbers.enacted} new law${d.numbers.enacted === 1 ? '' : 's'}`)
  return parts.join(' · ') || 'Your week in Congress, from the official record'
}

const FOOTNOTE = 'Nonpartisan · Not affiliated with the U.S. Government · Votes from the House Clerk and senate.gov · Bills from Congress.gov · Summaries by the Congressional Research Service; lines marked "AI summary" are written by AI from the bill and can be wrong, so check the bill page · News links are outside coverage, not checked or endorsed by us.'

export function buildWeeklyDigestHtml(d: WeeklyDigest): string {
  const pre = digestPreheader(d)
  const delegation = d.placeLabel == null || d.members.length === 0 ? '' :
    rule + section(label(`Your members of Congress · ${d.placeName ?? d.placeLabel}`) + d.members.map(memberCard).join(''))
  const closest = d.closest.length ? rule + section(label('Closest votes this week') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.closest.map(closeRow).join('')}</table>`, '24px 32px 4px') : ''
  const followed = d.followed.length ? rule + section(label("Bills you're following") +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.followed.map(followedRow).join('')}</table>`) : ''
  const question = d.question ? rule + section(`
    ${label('One question for you')}
    <p style="margin:0;font-family:${SERIF};font-size:19px;line-height:1.35;color:#111827;">Would you vote Yes or No on ${esc(d.question.phrase)}?</p>
    <p style="margin:10px 0 0;font-size:14px;color:#374151;line-height:1.6;">${esc(d.question.summary)}</p>
    <p style="margin:4px 0 0;">${small(`Summary by the Congressional Research Service · ${nb(d.question.code)}`)}</p>
    <p style="margin:16px 0 0;"><a href="${href(d.question.url)}" style="display:inline-block;background:${NAVY};color:#ffffff;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;text-decoration:none;">Read it and vote</a></p>
    ${d.question.tally ? `<p style="margin:10px 0 0;font-size:12px;color:#6b7280;">So far on Democracy Unlocked: ${d.question.tally.yes} Yes · ${d.question.tally.no} No</p>` : ''}`) : ''
  const forward = d.placeName
    ? `Know someone else in ${esc(d.placeName)}? Forward this, or send them to <a href="${href(d.signupUrl)}" style="color:${NAVY};font-weight:600;">democracyunlocked.com/digest</a>.`
    : `Know someone who'd want this? Forward it, or send them to <a href="${href(d.signupUrl)}" style="color:${NAVY};font-weight:600;">democracyunlocked.com/digest</a>.`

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
      ${section(`<p style="margin:0;font-size:13px;color:#374151;line-height:1.6;">${forward}</p>
        <p style="margin:10px 0 0;font-size:13px;color:#374151;line-height:1.6;">${d.greeting ? `${esc(d.greeting)}, this` : 'This'} email is new. Reply and tell us one thing to cut or add; a person reads every reply.</p>
        <p style="margin:12px 0 0;font-size:12px;color:#6b7280;line-height:1.8;">${d.links.map(l => `<a href="${href(l.url)}" style="color:${NAVY};font-weight:600;">${esc(l.label)}</a>`).join(' &nbsp;·&nbsp; ')}</p>`)}
      <tr><td style="padding:16px 32px;background:#f7f8fb;border-top:1px solid #e5e7eb;">
        <p style="margin:0;font-size:11px;color:#6b7280;line-height:1.6;">${esc(FOOTNOTE)}<br/>
          <a href="${href(d.unsubUrl)}" style="color:#6b7280;">${esc(d.unsubLabel)}</a></p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

/** Plain-text version (sent alongside the HTML; spam filters and screen readers like it). */
export function buildWeeklyDigestText(d: WeeklyDigest): string {
  const L: string[] = [`DEMOCRACY UNLOCKED · Week of ${d.weekOf}`, '']
  L.push(heroCells(d).map(([v, l]) => `${v} ${l}`).join(' | '), '', headlineText(d), '')
  if (d.placeLabel && d.members.length) {
    L.push(`YOUR MEMBERS OF CONGRESS · ${d.placeName ?? d.placeLabel}`)
    for (const m of d.members) {
      L.push('', `${m.name} (${m.role})`)
      if (!m.votes.length) L.push('  No recorded votes on bills this week.')
      for (const v of m.votes) {
        L.push(`  ${v.choice.toUpperCase()}: ${v.title} (${v.code}, vote ${v.action})`)
        if (v.explain) L.push(`    ${explainText(v.explain)}`)
        L.push(`    ${v.url}`)
      }
      if (m.moreVotes) L.push(`  + ${m.moreVotes} more: ${m.recordUrl}`)
    }
    L.push('')
  }
  if (d.closest.length) {
    L.push('CLOSEST VOTES THIS WEEK')
    for (const c of d.closest) L.push(`  ${c.yes}–${c.no} (${c.chamber}): ${c.title} (${c.code})`, `    ${c.url}`)
    L.push('')
  }
  if (d.followed.length) {
    L.push("BILLS YOU'RE FOLLOWING")
    for (const b of d.followed) L.push(`  ${b.title} (${b.code}): ${b.stage}`, `    ${b.url}`)
    L.push('')
  }
  if (d.question) L.push('ONE QUESTION FOR YOU', `Would you vote Yes or No on ${d.question.phrase}?`, d.question.summary, `Read it and vote: ${d.question.url}`, '')
  L.push(`Forward this, or sign up at ${d.signupUrl}`, 'Reply and tell us one thing to cut or add.', '', FOOTNOTE, `${d.unsubLabel}: ${d.unsubUrl}`)
  return L.join('\n')
}

/** Subject line: leads with the most personal number available. */
export function digestSubject(d: Pick<WeeklyDigest, 'placeLabel' | 'members' | 'followed' | 'numbers' | 'closest'>): string {
  const votes = memberVoteCount(d)
  const close = d.closest[0] ? ` · closest was ${d.closest[0].yes}–${d.closest[0].no}` : ''
  if (d.placeLabel && votes > 0) return `Your members of Congress cast ${votes} vote${votes === 1 ? '' : 's'} this week${close}`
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
  const { whole, rest } = sentences(text)
  // Short enough: drop only a trailing fragment (mid-list, mid-sentence).
  if (text.length <= max) return !rest || whole.length === 0 ? text : whole.join(' ')
  let out = ''
  for (const s of whole) {
    if ((out ? out + ' ' + s : s).length > max) break
    out = out ? out + ' ' + s : s
  }
  if (out) return out
  return text.slice(0, max).replace(/\s+\S*$/, '') + '…'
}
