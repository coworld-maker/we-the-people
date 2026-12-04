'use client'

import { useEffect, useState } from 'react'

/** On/off switch for the weekly digest and other emails (User.emailNotifications). */
export default function EmailPreferenceToggle() {
  const [on, setOn] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/account/email-preferences')
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => setOn(Boolean(d.emailNotifications)))
      .catch(() => setError("Couldn't load your email setting. Refresh to try again."))
  }, [])

  async function toggle() {
    if (on === null || saving) return
    const next = !on
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/account/email-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailNotifications: next }),
      })
      if (!res.ok) throw new Error()
      setOn((await res.json()).emailNotifications)
    } catch {
      setError("Couldn't save. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[--text]">Weekly digest and notification emails</p>
          <p className="text-xs text-[--text-muted]">
            {on === null ? 'Loading…' : on ? 'On: we’ll email you updates on bills you follow.' : 'Off: we won’t send you these emails.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on ?? false}
          aria-label="Email notifications"
          disabled={on === null || saving}
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-[--accent]' : 'bg-[--surface-tertiary] border border-[--border]'}`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
      </div>
      {error && <p className="text-xs text-red-600 mt-2" role="alert">{error}</p>}
    </div>
  )
}
