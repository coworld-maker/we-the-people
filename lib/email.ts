/**
 * Thin email sender — calls the Resend REST API directly.
 * No npm package needed; set RESEND_API_KEY in Vercel env vars.
 *
 * Get your key at https://resend.com → API Keys.
 * Add a verified "From" domain (democracyunlocked.com) under Domains.
 */

const FROM = 'Democracy Unlocked <updates@democracyunlocked.com>'
const RESEND_URL = 'https://api.resend.com/emails'

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export interface EmailPayload {
  to: string | string[]
  subject: string
  html: string
  replyTo?: string
  /** Extra headers, e.g. List-Unsubscribe for one-click unsubscribe in Gmail/Apple Mail. */
  headers?: Record<string, string>
}

export async function sendEmail(payload: EmailPayload): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY not set — skipping send')
    return false
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: Array.isArray(payload.to) ? payload.to : [payload.to],
        subject: payload.subject,
        html: payload.html,
        reply_to: payload.replyTo,
        ...(payload.headers ? { headers: payload.headers } : {}),
      }),
    })

    if (!res.ok) {
      const err = await res.text()
      console.error('[email] Resend error:', res.status, err)
      return false
    }

    return true
  } catch (e) {
    console.error('[email] fetch failed:', e)
    return false
  }
}

// ---------------------------------------------------------------------------
// Digest email template
// ---------------------------------------------------------------------------

interface DigestBill {
  title: string
  shortTitle: string | null
  status: string
  latestActionText: string | null
  latestActionDate: Date | null
  url: string
}

interface DigestData {
  firstName: string
  followedBills: DigestBill[]   // bills they follow that moved this week
  trendingBills: DigestBill[]   // top bills by recent action (non-followed)
  unsubUrl: string
}

const STATUS_LABEL: Record<string, string> = {
  enacted: 'Enacted',
  passed_both: 'Passed Congress',
  resolving_differences: 'In Conference',
  passed_chamber: 'Passed a Chamber',
  reported: 'Left Committee',
  failed: 'Failed',
  in_committee: 'Active in Committee',
  introduced: 'New Activity',
}

function billRow(bill: DigestBill): string {
  const name = escapeHtml(bill.shortTitle || bill.title)
  const status = escapeHtml(STATUS_LABEL[bill.status] || 'Updated')
  const url = encodeURI(bill.url)
  const date = bill.latestActionDate
    ? new Date(bill.latestActionDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : ''

  return `
    <tr>
      <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
        <a href="${url}" style="font-weight:600;color:#2563eb;text-decoration:none;font-size:14px;line-height:1.4;">${name}</a>
        <div style="margin-top:4px;font-size:12px;color:#6b7280;">
          <span style="display:inline-block;background:#dbeafe;color:#1d4ed8;padding:1px 8px;border-radius:9999px;font-weight:600;">
            ${status}
          </span>
          ${date ? `<span style="margin-left:8px;">${escapeHtml(date)}</span>` : ''}
        </div>
        ${bill.latestActionText ? `<div style="margin-top:4px;font-size:12px;color:#9ca3af;line-height:1.4;">${escapeHtml(bill.latestActionText)}</div>` : ''}
      </td>
    </tr>`
}

export function buildDigestHtml(data: DigestData): string {
  const greetName = data.firstName || 'Citizen'
  const hasFollowed = data.followedBills.length > 0
  const hasTrending = data.trendingBills.length > 0

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Your weekly civic digest</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 16px;">
    <tr><td>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.1);">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#1e3a5f 0%,#2563eb 100%);padding:28px 32px;">
            <p style="margin:0;font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-.3px;">Democracy Unlocked</p>
            <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,.7);">Your weekly civic digest</p>
          </td>
        </tr>

        <!-- Greeting -->
        <tr>
          <td style="padding:28px 32px 0;">
            <p style="margin:0;font-size:16px;font-weight:600;color:#111827;">Hey ${greetName} 👋</p>
            <p style="margin:8px 0 0;font-size:14px;color:#6b7280;line-height:1.6;">
              Here's what moved in Congress this week that you should know about.
            </p>
          </td>
        </tr>

        ${hasFollowed ? `
        <!-- Bills you follow -->
        <tr>
          <td style="padding:24px 32px 0;">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#9ca3af;">Bills you're following</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              ${data.followedBills.map(billRow).join('')}
            </table>
          </td>
        </tr>` : ''}

        ${hasTrending ? `
        <!-- Also moving -->
        <tr>
          <td style="padding:24px 32px 0;">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#9ca3af;">
              ${hasFollowed ? 'Also moving this week' : 'Moving in Congress this week'}
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              ${data.trendingBills.map(billRow).join('')}
            </table>
          </td>
        </tr>` : ''}

        <!-- CTA -->
        <tr>
          <td style="padding:28px 32px;">
            <a href="https://www.democracyunlocked.com/bills"
               style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none;">
              Browse all bills →
            </a>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:20px 32px;border-top:1px solid #e5e7eb;background:#f9fafb;">
            <p style="margin:0;font-size:11px;color:#9ca3af;line-height:1.6;">
              © ${new Date().getFullYear()} Democracy Unlocked · Not affiliated with the U.S. Government<br/>
              Bill data sourced from Congress.gov API · AI summaries should be verified before acting<br/>
              <a href="${data.unsubUrl}" style="color:#9ca3af;">Unsubscribe from digest emails</a>
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

// ---------------------------------------------------------------------------
// Account-free digest: confirmation + weekly "what your delegation did"
// ---------------------------------------------------------------------------

function shell(title: string, body: string, footer: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 16px;"><tr><td>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:#0A2463;padding:24px 32px;">
        <p style="margin:0;font-size:18px;font-weight:800;color:#ffffff;">Democracy Unlocked</p>
        <p style="margin:6px 0 0;font-size:13px;color:#B7C1D8;">${escapeHtml(title)}</p>
      </td></tr>
      ${body}
      <tr><td style="padding:20px 32px;border-top:1px solid #e5e7eb;background:#f9fafb;">
        <p style="margin:0;font-size:11px;color:#6b7280;line-height:1.6;">${footer}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

const LEGAL = `Democracy Unlocked · Nonpartisan · Not affiliated with the U.S. Government<br/>Votes from the House Clerk and senate.gov · Bills from Congress.gov`

export function buildConfirmHtml(data: { confirmUrl: string; placeLabel: string }): string {
  const body = `
      <tr><td style="padding:28px 32px;">
        <p style="margin:0;font-size:15px;color:#111827;line-height:1.6;">
          Confirm you want a weekly email showing how your members of Congress for <strong>${escapeHtml(data.placeLabel)}</strong> voted on bills.
        </p>
        <p style="margin:24px 0;">
          <a href="${encodeURI(data.confirmUrl)}" style="display:inline-block;background:#0A2463;color:#ffffff;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none;">Confirm my email</a>
        </p>
        <p style="margin:0;font-size:12px;color:#6b7280;line-height:1.6;">
          If you didn't ask for this, ignore this email; nothing will be sent and the request expires.
        </p>
      </td></tr>`
  return shell('Confirm your weekly delegation digest', body, LEGAL)
}

export interface DelegationVoteLine {
  member: string          // "Sen. Jane Doe (D)"
  sentence: string        // "Voted Yes to pass"
  code: string            // "H.R. 1234"
  title: string
  url: string
  date: string | null     // "Dec 2"
  sourceUrl: string | null
}

export interface DelegationDigestData {
  placeLabel: string                 // "GA-5" / "Georgia (senators)"
  members: string[]                  // display names, for the "no votes" line
  votes: DelegationVoteLine[]
  moving: DigestBill[]
  manageUrl: string                  // unsubscribe
  lookupUrl: string
}

export function buildDelegationDigestHtml(d: DelegationDigestData): string {
  const voteRows = d.votes.map(v => `
    <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
      <div style="font-size:12px;color:#374151;font-weight:700;">${escapeHtml(v.member)} · ${escapeHtml(v.sentence)}</div>
      <a href="${encodeURI(v.url)}" style="display:block;margin-top:4px;font-size:14px;font-weight:600;color:#0A2463;text-decoration:none;line-height:1.4;">
        <span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;">${escapeHtml(v.code)}</span> ${escapeHtml(v.title)}
      </a>
      <div style="margin-top:4px;font-size:12px;color:#6b7280;">
        ${v.date ? escapeHtml(v.date) : ''}${v.sourceUrl ? `${v.date ? ' · ' : ''}<a href="${encodeURI(v.sourceUrl)}" style="color:#6b7280;">Official record</a>` : ''}
      </div>
    </td></tr>`).join('')

  const votesBlock = d.votes.length > 0
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${voteRows}</table>`
    : `<p style="margin:8px 0 0;font-size:14px;color:#6b7280;line-height:1.6;">No recorded votes on bills this week from ${escapeHtml(d.members.join(', ') || 'your delegation')}.</p>`

  const body = `
      <tr><td style="padding:28px 32px 0;">
        <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#6b7280;">How your delegation voted · ${escapeHtml(d.placeLabel)}</p>
        ${votesBlock}
      </td></tr>
      ${d.moving.length > 0 ? `
      <tr><td style="padding:24px 32px 0;">
        <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#6b7280;">Also moving in Congress</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.moving.map(billRow).join('')}</table>
      </td></tr>` : ''}
      <tr><td style="padding:28px 32px;">
        <a href="${encodeURI(d.lookupUrl)}" style="display:inline-block;background:#0A2463;color:#ffffff;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none;">See their full records</a>
      </td></tr>`
  return shell('Your delegation this week', body,
    `${LEGAL}<br/>You signed up with your ZIP code; no account was created. <a href="${encodeURI(d.manageUrl)}" style="color:#6b7280;">Unsubscribe</a>`)
}

export interface NewDelegationMember {
  name: string            // "Sen. Jane Doe (D)"
  status: string          // "New to the Senate this Congress" / "In the House since 2019"
  committees: string[]
  employers: { name: string; total: string }[]
  donorNote: string | null
  url: string
}

export function buildNewDelegationHtml(d: {
  congressLabel: string   // "120th"
  placeLabel: string
  members: NewDelegationMember[]
  pageUrl: string
  unsubUrl: string
}): string {
  const card = (m: NewDelegationMember) => `
    <tr><td style="padding:16px 0;border-bottom:1px solid #e5e7eb;">
      <a href="${encodeURI(m.url)}" style="font-size:15px;font-weight:700;color:#0A2463;text-decoration:none;">${escapeHtml(m.name)}</a>
      <div style="margin-top:2px;font-size:12px;color:#374151;">${escapeHtml(m.status)}</div>
      <div style="margin-top:8px;font-size:12px;color:#6b7280;"><strong style="color:#374151;">Committees:</strong>
        ${m.committees.length ? escapeHtml(m.committees.slice(0, 5).join(' · ')) : 'Not yet assigned'}</div>
      ${m.employers.length ? `<div style="margin-top:6px;font-size:12px;color:#6b7280;"><strong style="color:#374151;">Top employers of individual donors:</strong>
        ${m.employers.map(e => `${escapeHtml(e.name)} (${escapeHtml(e.total)})`).join(' · ')}
        ${m.donorNote ? `<div style="margin-top:2px;font-size:11px;color:#9ca3af;">${escapeHtml(m.donorNote)}</div>` : ''}</div>` : ''}
    </td></tr>`
  const body = `
      <tr><td style="padding:28px 32px 0;">
        <p style="margin:0;font-size:15px;color:#111827;line-height:1.6;">
          The ${escapeHtml(d.congressLabel)} Congress was sworn in on January 3. Here is who represents <strong>${escapeHtml(d.placeLabel)}</strong> now.
        </p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${d.members.map(card).join('')}</table>
        <p style="margin:12px 0 0;font-size:11px;color:#9ca3af;line-height:1.5;">
          Committee assignments for a new Congress are usually set in January; until they are published this shows the latest list.
          Donor figures are itemized contributions from people who listed that employer, not money from the organization (FEC).
        </p>
      </td></tr>
      <tr><td style="padding:24px 32px 28px;">
        <a href="${encodeURI(d.pageUrl)}" style="display:inline-block;background:#0A2463;color:#ffffff;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none;">See your delegation</a>
        <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">Your Monday digest continues with how each of them votes.</p>
      </td></tr>`
  return shell(`Meet your ${d.congressLabel} Congress delegation`, body,
    `${LEGAL}<br/><a href="${encodeURI(d.unsubUrl)}" style="color:#6b7280;">Unsubscribe</a>`)
}
