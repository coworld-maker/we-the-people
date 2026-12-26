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
  /** Plain-text alternative, sent alongside the HTML. */
  text?: string
  replyTo?: string
  /** Extra headers, e.g. List-Unsubscribe for one-click unsubscribe in Gmail/Apple Mail. */
  headers?: Record<string, string>
}

// Resend allows 10 requests a second. Bulk senders (weekly digest, new
// delegation) call this in a loop with nothing in between, and on 2026-12-07
// 14 of 24 digests were refused with 429. Space sends ≥250 ms apart (4/s,
// headroom for other traffic) and retry a 429 after the time Resend asks for.
const MIN_GAP_MS = 250
const MAX_429_RETRIES = 3
let nextSlot = 0
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function waitTurn(): Promise<void> {
  const now = Date.now()
  const at = Math.max(now, nextSlot)
  nextSlot = at + MIN_GAP_MS
  if (at > now) await sleep(at - now)
}

export async function sendEmail(payload: EmailPayload): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY not set — skipping send')
    return false
  }

  try {
    const body = JSON.stringify({
      from: FROM,
      to: Array.isArray(payload.to) ? payload.to : [payload.to],
      subject: payload.subject,
      html: payload.html,
      ...(payload.text ? { text: payload.text } : {}),
      reply_to: payload.replyTo,
      ...(payload.headers ? { headers: payload.headers } : {}),
    })

    for (let attempt = 0; ; attempt++) {
      await waitTurn()
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body,
        // Generous: a send we give up on may still arrive, and would then be
        // reported as failed and sent again on the next run.
        signal: AbortSignal.timeout(30_000),
      })
      if (res.ok) return true

      const err = await res.text()
      if (res.status === 429 && attempt < MAX_429_RETRIES) {
        const retryAfter = Number(res.headers.get('retry-after'))
        await sleep(retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : 1000 * (attempt + 1))
        continue
      }
      console.error('[email] Resend error:', res.status, err)
      return false
    }
  } catch (e) {
    console.error('[email] fetch failed:', e)
    return false
  }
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
