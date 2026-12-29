'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { LobbyingRow } from '@/lib/data/lobbying'

function Row({ row }: { row: LobbyingRow }) {
  const inHouse = row.registrant === row.client
  return (
    <li className="py-3">
      {/* Names exactly as filed: re-casing them mangles real ones (NAACP). */}
      <p className="text-sm font-semibold text-[--text] break-words">{row.client}</p>
      <p className="text-xs text-[--text-muted] break-words">
        {inHouse ? 'Filed for itself' : `Filed by ${row.registrant}`}
        {row.latestPeriod && ` · latest ${row.latestPeriod}`}
        {row.periods > 1 && ` · ${row.periods} quarters`}
      </p>
      <p className="mt-1 text-xs text-[--text-secondary] line-clamp-2 break-words">{row.snippet}</p>
      {row.filingUrl && (
        <a href={row.filingUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 sm:mt-1 text-xs font-semibold text-[--accent] hover:underline">
          Official filing<span className="sr-only"> for {row.client} (opens in a new tab)</span>
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      )}
    </li>
  )
}

/**
 * The registrations on a bill. `initial` is built into the page; the rest load
 * on request, so a bill with hundreds doesn't make every cached copy of its
 * page (and each metered rebuild) that much bigger.
 */
export default function AllRegistrations({ billId, initial, total }: {
  billId: string; initial: LobbyingRow[]; total: number
}) {
  const [rows, setRows] = useState(initial)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const more = !loaded && total > rows.length

  async function loadAll() {
    if (loading) return
    setLoading(true); setFailed(false)
    try {
      const res = await fetch(`/api/bills/${billId}/lobbying`)
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      setRows(data.registrations)
      setLoaded(true)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <ul className="divide-y divide-[--border]">
        {rows.map(r => <Row key={`${r.registrant}|${r.client}`} row={r} />)}
      </ul>
      {more && (
        <button type="button" onClick={loadAll} aria-disabled={loading} className="btn-secondary text-sm mt-2">
          {loading ? 'Loading…' : `Show all ${total.toLocaleString()}`}
        </button>
      )}
      <p role="status" className={failed ? 'mt-2 text-sm text-[--text-secondary]' : 'sr-only'}>
        {failed ? 'The full list didn’t load. Please try again.' : loaded ? `Showing all ${rows.length}.` : ''}
      </p>
    </>
  )
}
