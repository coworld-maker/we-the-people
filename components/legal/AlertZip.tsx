'use client'

import { useEffect, useState } from 'react'
import { abbrToName } from '@/lib/utils/state-codes'

interface Saved { zip: string | null; state: string | null; district: string | null }
interface Place { state: string; district: string }

const districtName = (d: string) => (d === '0' ? 'at-large district' : `District ${d}`)
const stateName = (s: string) => abbrToName(s) ?? s

/** The member's optional ZIP: turns on alerts about how their members of Congress vote. */
export default function AlertZip() {
  const [saved, setSaved] = useState<Saved | null>(null)
  const [zip, setZip] = useState('')
  const [options, setOptions] = useState<Place[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/account/zip')
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setSaved)
      .catch(() => setError("Couldn't load your ZIP. Refresh to try again."))
  }, [])

  async function save(value: string, choice: Partial<Place> & { senatorsOnly?: boolean } = {}) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/account/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zip: value, ...choice }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) return setError(data?.error ?? "Couldn't save. Please try again.")
      if (!data.saved) {
        setZip(value)
        return setOptions(data.options)
      }
      setSaved(data)
      setOptions(null)
      setZip('')
    } catch {
      setError("Couldn't save. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/account/zip', { method: 'DELETE' })
      if (!res.ok) throw new Error()
      setSaved({ zip: null, state: null, district: null })
      setOptions(null)
    } catch {
      setError("Couldn't remove it. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  const link = 'inline-flex items-center min-h-[44px] text-xs font-semibold text-[--accent] hover:underline disabled:opacity-50'

  return (
    <div>
      <p className="text-sm text-[--text-secondary]">
        The bell tells you when a bill you follow passes, fails or becomes law. Add your ZIP to also hear how your members
        of Congress vote on passing bills. It&apos;s optional, stored encrypted, and removing it stops those alerts.
      </p>

      {saved && (
        <p role="status" className="mt-3 text-sm font-semibold text-[--text]">
          {!saved.zip || !saved.state
            ? 'No ZIP saved. Alerts only cover bills you follow.'
            : saved.district
              ? `ZIP ${saved.zip}: ${stateName(saved.state)}, ${districtName(saved.district)}. Vote alerts cover your senators and House member.`
              : `ZIP ${saved.zip}: vote alerts cover your ${stateName(saved.state)} senators only.`}
        </p>
      )}
      {saved?.zip && !options && (
        <div className="flex gap-5">
          {!saved.district && (
            <button type="button" disabled={busy} onClick={() => save(saved.zip!)} className={link}>
              Choose a district for {saved.zip}
            </button>
          )}
          <button type="button" disabled={busy} onClick={remove} className={link}>Remove my ZIP</button>
        </div>
      )}

      {saved && !options && (
        <form onSubmit={e => { e.preventDefault(); save(zip) }} className="mt-3 flex gap-2 max-w-sm">
          <label htmlFor="alert-zip" className="sr-only">ZIP code</label>
          <input
            id="alert-zip"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            value={zip}
            onChange={e => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
            placeholder={saved.zip ? 'Change ZIP code' : 'Enter ZIP code'}
            className="flex-1 min-w-0 px-4 py-2.5 rounded-xl border border-[--border] bg-[--surface-secondary] text-base sm:text-sm text-[--text] placeholder:text-[--text-muted] focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-[--accent] transition-colors"
          />
          <button
            type="submit"
            disabled={busy || zip.length !== 5}
            className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[--accent] text-white text-sm font-semibold hover:bg-[--accent-hover] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
          >
            Save
          </button>
        </form>
      )}

      {options && (
        <fieldset className="mt-3" disabled={busy}>
          <legend className="text-sm font-semibold text-[--text]">ZIP {zip} covers more than one district</legend>
          <p className="text-xs text-[--text-muted] mt-1 mb-3">
            Pick the one on your voter card; we won&apos;t guess. Not sure?{' '}
            <a href="https://www.house.gov/representatives/find-your-representative" target="_blank" rel="noopener noreferrer" className="underline hover:text-[--text]">
              Look it up on house.gov<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
          <div className="flex flex-wrap gap-2">
            {options.map(o => (
              <button
                key={`${o.state}-${o.district}`}
                type="button"
                onClick={() => save(zip, o)}
                className="px-4 min-h-[44px] rounded-xl border border-[--border] text-sm text-[--text] hover:border-[--accent] hover:text-[--accent] transition-colors"
              >
                {stateName(o.state)}, {districtName(o.district)}
              </button>
            ))}
          </div>
          <div className="flex gap-5 mt-1">
            {/* A ZIP in two states has two sets of senators, so there is nothing safe to skip to. */}
            {new Set(options.map(o => o.state)).size === 1 && (
              <button type="button" onClick={() => save(zip, { senatorsOnly: true })} className={link}>
                Skip, just my senators
              </button>
            )}
            <button type="button" onClick={() => { setOptions(null); setZip('') }} className={link}>Cancel</button>
          </div>
        </fieldset>
      )}

      {error && <p className="text-xs text-red-600 mt-2" role="alert">{error}</p>}
    </div>
  )
}
