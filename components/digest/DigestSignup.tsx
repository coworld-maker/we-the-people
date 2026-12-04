'use client'

// Weekly "how your delegation voted" email with ZIP + email only, no account.
// Shown under both ZIP lookups (they pass the ZIP and chosen district) and on
// /digest (which asks for the ZIP itself).

import { useState } from 'react'
import { Mail, Loader2, Check } from 'lucide-react'

const TONES = {
  dark: {
    box: 'rounded-lg border border-white/15 bg-white/[0.06] p-4',
    title: 'text-white', muted: 'text-[#B7C1D8]',
    input: 'bg-white/10 border-white/20 text-white placeholder:text-[#B7C1D8] focus:ring-[#E8B33C]/50',
    button: 'bg-[#E8B33C] text-[#0A2463] hover:bg-[#f0c45a]',
    error: 'text-[#FFB4A8]', ok: 'text-white',
  },
  light: {
    box: 'card p-5',
    title: 'text-[--text]', muted: 'text-[--text-muted]',
    input: 'bg-[--surface-secondary] border-[--border] text-[--text] placeholder:text-[--text-muted] focus:ring-[--accent]/40',
    button: 'bg-[--accent] text-white hover:bg-[--accent-hover]',
    error: 'text-red-600', ok: 'text-[--text]',
  },
} as const

export default function DigestSignup({ zip: givenZip, state, district, tone = 'light', heading }: {
  zip?: string
  state?: string
  district?: string | null
  tone?: keyof typeof TONES
  heading?: string
}) {
  const t = TONES[tone]
  const [zip, setZip] = useState(givenZip ?? '')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('') // honeypot
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [msg, setMsg] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setStatus('sending'); setMsg('')
    try {
      const res = await fetch('/api/digest/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, zip: givenZip ?? zip, state, district: district ?? undefined, website }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setStatus('error'); setMsg(data.error ?? 'Something went wrong. Try again.'); return }
      setStatus('done'); setMsg(data.message ?? 'Check your inbox for a confirmation link.')
    } catch {
      setStatus('error'); setMsg('Something went wrong. Try again.')
    }
  }

  if (status === 'done') {
    return (
      <div className={t.box} role="status">
        <p className={`flex items-center gap-2 text-sm font-semibold ${t.ok}`}><Check className="w-4 h-4" /> {msg}</p>
        <p className={`mt-1 text-xs ${t.muted}`}>The link expires in 7 days. Nothing is sent until you click it.</p>
      </div>
    )
  }

  const inputCls = `px-3 py-2.5 rounded-lg border text-sm focus:outline-none focus:ring-2 ${t.input}`
  return (
    <form onSubmit={submit} className={t.box}>
      <p className={`flex items-center gap-2 text-sm font-semibold ${t.title}`}>
        <Mail className="w-4 h-4 shrink-0" /> {heading ?? 'Get their votes by email every Monday'}
      </p>
      <p className={`mt-1 text-xs ${t.muted}`}>
        How your two senators and your House member voted on bills that week, with links to the official record. No account, no password. Unsubscribe in one click.
      </p>
      <div className="mt-3 flex flex-col sm:flex-row gap-2">
        {givenZip == null && (
          <>
            <label htmlFor="digest-zip" className="sr-only">ZIP code</label>
            <input id="digest-zip" required inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" maxLength={5}
              value={zip} onChange={e => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
              placeholder="ZIP code" className={`${inputCls} sm:w-28`} />
          </>
        )}
        <label htmlFor={`digest-email-${tone}`} className="sr-only">Email address</label>
        <input id={`digest-email-${tone}`} type="email" required autoComplete="email" value={email}
          onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className={`${inputCls} flex-1 min-w-0`} />
        {/* Honeypot: hidden from people and screen readers. */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"
          value={website} onChange={e => setWebsite(e.target.value)} className="hidden" />
        <button type="submit" disabled={status === 'sending'}
          className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg text-sm font-bold disabled:opacity-60 ${t.button}`}>
          {status === 'sending' && <Loader2 className="w-4 h-4 animate-spin" />} Email me
        </button>
      </div>
      {status === 'error' && <p role="alert" className={`mt-2 text-xs ${t.error}`}>{msg}</p>}
      {district === null && (
        <p className={`mt-2 text-xs ${t.muted}`}>Your ZIP spans several districts, so this covers your senators only. Pick your district above to include your House member.</p>
      )}
    </form>
  )
}
