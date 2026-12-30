'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Mail } from 'lucide-react'

/** Asks for the weekly email once. The dashboard shows it until the member answers. */
export default function EmailChoice() {
  const [saving, setSaving] = useState(false)
  const [answer, setAnswer] = useState<boolean | null>(null)
  const [error, setError] = useState(false)

  async function choose(on: boolean) {
    setSaving(true)
    setError(false)
    try {
      const res = await fetch('/api/account/email-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailNotifications: on }),
      })
      if (!res.ok) throw new Error()
      setAnswer(on)
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="email-choice" className="card p-5">
      <div className="flex items-start gap-3">
        <Mail className="w-4 h-4 mt-0.5 text-[--accent] shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h2 id="email-choice" className="font-display text-sm font-bold text-[--text]">Want a weekly email?</h2>
          <div role="status">
            {answer !== null && (
              <p className="text-sm text-[--text-secondary] mt-1">
                {answer ? 'You’re signed up.' : 'OK, we won’t send it.'} You can change this any time in{' '}
                <Link href="/account/privacy" className="text-[--accent] underline">Privacy Controls</Link>.
              </p>
            )}
          </div>
          {answer === null && (
            <>
              <p className="text-sm text-[--text-secondary] mt-1">
                Once a week: what Congress voted on, how your senators voted if you’ve picked a state, and updates on
                bills you follow. We only send it if you say yes.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" disabled={saving} onClick={() => choose(true)} className="btn-primary text-sm">
                  Yes, email me weekly
                </button>
                <button type="button" disabled={saving} onClick={() => choose(false)} className="btn-secondary text-sm">
                  No thanks
                </button>
              </div>
            </>
          )}
          {error && <p className="text-xs text-red-600 mt-2" role="alert">Couldn’t save. Please try again.</p>}
        </div>
      </div>
    </section>
  )
}
